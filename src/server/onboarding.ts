"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { currentCompetence } from "@/lib/competence";
import {
  calculateEmergencyReserve,
  calculateEssentialCost,
  computeAllocation,
} from "@/lib/engines/budget-engine";
import { requireUserId } from "@/server/auth";
import { ensureCompetence } from "@/server/competence";
import type { ActionResult } from "@/server/transactions";

/** Categorias padrão já mapeadas para os grupos do 50/30/20 (UC21). */
const DEFAULT_CATEGORIES: { name: string; group: "NEEDS" | "LIFESTYLE" | "GOALS" | "TITHE" }[] = [
  { name: "Moradia", group: "NEEDS" },
  { name: "Mercado", group: "NEEDS" },
  { name: "Contas (água, luz, internet)", group: "NEEDS" },
  { name: "Transporte", group: "NEEDS" },
  { name: "Saúde", group: "NEEDS" },
  { name: "Educação", group: "NEEDS" },
  { name: "Lazer", group: "LIFESTYLE" },
  { name: "Restaurantes", group: "LIFESTYLE" },
  { name: "Assinaturas", group: "LIFESTYLE" },
  { name: "Compras", group: "LIFESTYLE" },
  { name: "Metas e investimentos", group: "GOALS" },
  { name: "Dízimo", group: "TITHE" },
];

const schema = z.object({
  salaryCents: z.number().int().positive("Informe o salário."),
  salaryDay: z.number().int().min(1).max(31),
  salaryIncideDizimo: z.boolean(),
  reserveSavedCents: z.number().int().min(0),
  card: z
    .object({
      name: z.string().trim().min(1).max(40),
      limitCents: z.number().int().positive(),
      closingDay: z.number().int().min(1).max(31),
      dueDay: z.number().int().min(1).max(31),
    })
    .nullable(),
});

export type OnboardingInput = z.infer<typeof schema>;

export async function completeOnboardingAction(input: OnboardingInput): Promise<ActionResult> {
  const userId = await requireUserId();
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  const d = parsed.data;

  const already = await prisma.userSettings.findUnique({ where: { userId } });
  if (already) redirect("/");

  // RN19: custo essencial e reserva calculados pelo sistema; o usuário só informa o saldo guardado.
  const base = computeAllocation([
    { amountCents: d.salaryCents, incideDizimo: d.salaryIncideDizimo, incideAlocacao: true },
  ]).baseCents;
  const essential = calculateEssentialCost({ previousNeedsCents: [], activeNeedsRules: [], allocableBaseCents: base });
  const reserve = calculateEmergencyReserve({
    essentialCostCents: essential.cents,
    minEmergencyMonths: 3,
    currentCents: d.reserveSavedCents,
    allocableBaseCents: base,
  });

  await prisma.$transaction(async (db) => {
    await db.userSettings.create({ data: { userId } });
    await db.category.createMany({
      data: DEFAULT_CATEGORIES.map((c) => ({ userId, name: c.name, defaultBudgetGroup: c.group })),
    });
    await db.recurringRule.create({
      data: {
        userId,
        title: "Salário",
        amountCents: d.salaryCents,
        type: "INCOME",
        budgetGroup: "GOALS",
        paymentMethod: "PIX",
        dayOfMonth: d.salaryDay,
        frequency: "MONTHLY",
        incideDizimo: d.salaryIncideDizimo,
      },
    });
    await db.financialGoal.create({
      data: {
        userId,
        title: "Reserva de Emergência",
        targetAmountCents: reserve.targetCents,
        currentAmountCents: d.reserveSavedCents,
        monthlyContributionCents: reserve.suggestedMonthlyCents,
        isEmergencyFund: true,
        isTargetAuto: true,
      },
    });
    if (d.card) {
      await db.creditCard.create({
        data: {
          userId,
          name: d.card.name,
          limitCents: d.card.limitCents,
          closingDay: d.card.closingDay,
          dueDay: d.card.dueDay,
        },
      });
    }
  });

  await ensureCompetence(userId, currentCompetence());
  return { ok: true };
}
