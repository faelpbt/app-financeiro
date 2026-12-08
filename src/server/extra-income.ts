"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireUserId } from "@/server/auth";
import type { ActionResult } from "@/server/transactions";

const schema = z
  .object({
    mode: z.enum(["FIXED_AMOUNT", "PERCENT_OF_SALARY"]),
    targetAmountCents: z.number().int().positive().nullable(),
    targetPercentage: z.number().positive().max(1000).nullable(),
    targetProjectsCount: z.number().int().min(1).max(50).nullable(),
  })
  .refine((d) => (d.mode === "FIXED_AMOUNT" ? d.targetAmountCents !== null : d.targetPercentage !== null), {
    message: "Informe o valor da meta.",
  });
export type ExtraIncomeGoalInput = z.infer<typeof schema>;

/** RF11 / RN08: salva a meta de renda extra (uma por usuário). */
export async function saveExtraIncomeGoalAction(input: ExtraIncomeGoalInput): Promise<ActionResult> {
  const userId = await requireUserId();
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  const d = parsed.data;
  const data = {
    targetMode: d.mode,
    targetAmountCents: d.mode === "FIXED_AMOUNT" ? d.targetAmountCents : null,
    targetPercentage: d.mode === "PERCENT_OF_SALARY" ? d.targetPercentage : null,
    targetProjectsCount: d.targetProjectsCount,
    active: true,
  };
  await prisma.$transaction(async (db) => {
    const existing = await db.extraIncomeGoal.findFirst({ where: { userId }, orderBy: { createdAt: "asc" } });
    if (existing) await db.extraIncomeGoal.update({ where: { id: existing.id }, data });
    else await db.extraIncomeGoal.create({ data: { userId, ...data } });
  });
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function removeExtraIncomeGoalAction(): Promise<ActionResult> {
  const userId = await requireUserId();
  await prisma.extraIncomeGoal.deleteMany({ where: { userId } });
  revalidatePath("/", "layout");
  return { ok: true };
}
