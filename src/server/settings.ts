"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { currentCompetence } from "@/lib/competence";
import { requireUserId } from "@/server/auth";
import { refreshEmergencyReserve } from "@/server/reserve";
import type { ActionResult } from "@/server/transactions";

const refresh = () => revalidatePath("/", "layout");

const settingsSchema = z.object({
  minSafetyMarginCents: z.number().int().min(0),
  minEmergencyMonths: z.number().int().min(1).max(24),
  maxInstallmentCommitmentPct: z.number().int().min(1).max(100),
});
export type SettingsInput = z.infer<typeof settingsSchema>;

export async function updateSettingsAction(input: SettingsInput): Promise<ActionResult> {
  const userId = await requireUserId();
  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };

  await prisma.$transaction(async (db) => {
    await db.userSettings.update({ where: { userId }, data: parsed.data });
    await refreshEmergencyReserve(db, userId, currentCompetence());
  });
  refresh();
  return { ok: true };
}

const categorySchema = z
  .object({
    name: z.string().trim().min(1, "Informe o nome.").max(40),
    group: z.enum(["NEEDS", "LIFESTYLE", "GOALS"]),
    monthlyLimitCents: z.number().int().positive().nullable(),
    strictLimit: z.boolean(),
  })
  .refine((c) => !c.strictLimit || c.monthlyLimitCents !== null, {
    message: "Defina um teto mensal para usar o teto rígido.",
  });
export type CategoryInput = z.infer<typeof categorySchema>;

export async function createCategoryAction(input: CategoryInput): Promise<ActionResult> {
  const userId = await requireUserId();
  const parsed = categorySchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  const d = parsed.data;
  await prisma.category.create({
    data: {
      userId,
      name: d.name,
      defaultBudgetGroup: d.group,
      monthlyLimitCents: d.monthlyLimitCents,
      strictLimit: d.strictLimit,
    },
  });
  refresh();
  return { ok: true };
}

export async function updateCategoryAction(id: string, input: CategoryInput): Promise<ActionResult> {
  const userId = await requireUserId();
  const parsed = categorySchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  const d = parsed.data;
  const found = await prisma.category.findFirst({ where: { id, userId } });
  if (!found) return { ok: false, error: "Categoria não encontrada." };
  await prisma.category.update({
    where: { id },
    data: {
      name: d.name,
      defaultBudgetGroup: d.group,
      monthlyLimitCents: d.monthlyLimitCents,
      strictLimit: d.strictLimit,
    },
  });
  refresh();
  return { ok: true };
}

export async function deleteCategoryAction(id: string): Promise<ActionResult> {
  const userId = await requireUserId();
  const found = await prisma.category.findFirst({ where: { id, userId } });
  if (!found) return { ok: false, error: "Categoria não encontrada." };
  if (found.defaultBudgetGroup === "TITHE") return { ok: false, error: "A categoria do dízimo não pode ser excluída." };
  // O histórico é preservado: categoryId vira NULL nos lançamentos (DER).
  await prisma.category.delete({ where: { id } });
  refresh();
  return { ok: true };
}
