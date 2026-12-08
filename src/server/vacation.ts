"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { addMonths, toDbDate } from "@/lib/competence";
import { requireUserId } from "@/server/auth";
import { ensureCompetence, syncTithe } from "@/server/competence";
import { thirteenthParts, thirteenthTitle, vacationExtraCents } from "@/lib/engines/vacation-engine";

export type VacationResult = { ok: true } | { ok: false; error: string };

const VACATION_TITLE = "Férias (diferença)";
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida.");

const vacationSchema = z.object({
  competence: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Mês inválido."),
  receivedCents: z.number().int().positive("Informe o valor que vai receber nas férias."),
  /** Salário líquido do mês seguinte, já reduzido pelo adiantamento (opcional). */
  nextSalaryCents: z.number().int().positive().nullable(),
  incideDizimo: z.boolean(),
});
export type VacationInput = z.infer<typeof vacationSchema>;

/**
 * RN20 (férias): o orçamento do mês continua usando o salário normal; o que passar dele vira renda
 * extra (caixa extra). No mês seguinte o salário é ajustado para o valor realmente recebido.
 */
export async function createVacationAction(input: VacationInput): Promise<VacationResult> {
  const userId = await requireUserId();
  const parsed = vacationSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  const d = parsed.data;
  const next = addMonths(d.competence, 1);

  await ensureCompetence(userId, d.competence);
  if (d.nextSalaryCents) await ensureCompetence(userId, next);

  const salary = await prisma.transaction.findFirst({
    where: { userId, competence: d.competence, type: "INCOME", incomeSource: "FIXED_SALARY" },
  });
  if (!salary) return { ok: false, error: "Não há salário lançado nesse mês. Cadastre o salário em Ajustes." };

  const extra = vacationExtraCents(d.receivedCents, salary.amountCents);
  if (extra <= 0) return { ok: false, error: "O valor das férias precisa ser maior que o salário do mês." };

  const already = await prisma.transaction.count({
    where: { userId, competence: d.competence, title: VACATION_TITLE },
  });
  if (already > 0) return { ok: false, error: "Já existem férias lançadas nesse mês. Exclua no Extrato para refazer." };

  let nextSalaryId: string | null = null;
  if (d.nextSalaryCents) {
    const nextSalary = await prisma.transaction.findFirst({
      where: { userId, competence: next, type: "INCOME", incomeSource: "FIXED_SALARY" },
    });
    if (!nextSalary) return { ok: false, error: "Não há salário lançado no mês seguinte." };
    if (nextSalary.status === "PAID") return { ok: false, error: "O salário do mês seguinte já está pago. Ajuste no Extrato." };
    nextSalaryId = nextSalary.id;
  }

  await prisma.$transaction(async (db) => {
    await db.transaction.create({
      data: {
        userId,
        title: VACATION_TITLE,
        amountCents: extra,
        type: "INCOME",
        budgetGroup: "GOALS",
        paymentMethod: "PIX",
        status: "PENDING",
        competence: d.competence,
        dueDate: salary.dueDate,
        incomeSource: "EXTRA_INCOME",
        incideDizimo: d.incideDizimo,
        incideAlocacao: false,
      },
    });
    await syncTithe(db, userId, d.competence);
    if (nextSalaryId && d.nextSalaryCents) {
      await db.transaction.update({
        where: { id: nextSalaryId },
        data: { amountCents: d.nextSalaryCents, isManualOverride: true },
      });
      await syncTithe(db, userId, next);
    }
  });

  revalidatePath("/", "layout");
  return { ok: true };
}

const thirteenthSchema = z
  .object({
    year: z.number().int().min(2000).max(2100),
    mode: z.enum(["SINGLE", "TWO"]),
    totalCents: z.number().int().positive("Informe o valor do 13º."),
    firstCents: z.number().int().positive().nullable(),
    firstDate: isoDate,
    secondDate: isoDate.nullable(),
    incideDizimo: z.boolean(),
  })
  .superRefine((v, ctx) => {
    if (v.mode === "TWO") {
      if (!v.secondDate) ctx.addIssue({ code: "custom", message: "Informe a data da 2ª parcela." });
      if (v.firstCents !== null && v.firstCents >= v.totalCents)
        ctx.addIssue({ code: "custom", message: "A 1ª parcela precisa ser menor que o total." });
    }
  });
export type ThirteenthInput = z.infer<typeof thirteenthSchema>;

/** RN20 (13º): entra como renda extra (dízimo + caixa extra), sem mexer nos tetos do orçamento. */
export async function createThirteenthAction(input: ThirteenthInput): Promise<VacationResult> {
  const userId = await requireUserId();
  const parsed = thirteenthSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  const d = parsed.data;

  const already = await prisma.transaction.count({
    where: { userId, competence: { startsWith: `${d.year}-` }, title: { startsWith: "13º salário" } },
  });
  if (already > 0) return { ok: false, error: `Já existe 13º lançado em ${d.year}. Exclua no Extrato para refazer.` };

  const parts = thirteenthParts(d.totalCents, d.mode, d.firstCents ?? undefined);
  const dates = d.mode === "SINGLE" ? [d.firstDate] : [d.firstDate, d.secondDate as string];

  await prisma.$transaction(async (db) => {
    for (let i = 0; i < parts.length; i++) {
      const competence = dates[i].slice(0, 7);
      await db.transaction.create({
        data: {
          userId,
          title: thirteenthTitle(d.mode, i),
          amountCents: parts[i],
          type: "INCOME",
          budgetGroup: "GOALS",
          paymentMethod: "PIX",
          status: "PENDING",
          competence,
          dueDate: toDbDate(dates[i]),
          incomeSource: "EXTRA_INCOME",
          incideDizimo: d.incideDizimo,
          incideAlocacao: false,
        },
      });
      await syncTithe(db, userId, competence);
    }
  });

  revalidatePath("/", "layout");
  return { ok: true };
}
