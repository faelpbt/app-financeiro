"use server";

import type { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { currentCompetence, toDbDate } from "@/lib/competence";
import { projectRecurring, dueDateFor } from "@/lib/engines/projection-engine";
import type { RuleInput } from "@/lib/engines/types";
import { requireUserId } from "@/server/auth";
import { draftToCreateData, syncTithe } from "@/server/competence";
import type { ActionResult } from "@/server/transactions";

type Db = Prisma.TransactionClient;

const ruleSchema = z.object({
  title: z.string().trim().min(1, "Informe um título.").max(80),
  amountCents: z.number().int().positive("Informe um valor maior que zero."),
  type: z.enum(["INCOME", "EXPENSE"]),
  budgetGroup: z.enum(["NEEDS", "LIFESTYLE", "GOALS"]),
  paymentMethod: z.enum(["PIX", "DEBIT", "CASH"]),
  categoryId: z.string().uuid().nullable(),
  dayOfMonth: z.number().int().min(1).max(31),
  incideDizimo: z.boolean(),
});

export type RuleFormInput = z.infer<typeof ruleSchema>;

const refresh = () => revalidatePath("/", "layout");

/** Competências já abertas (com lançamentos) da vigente em diante, mais a vigente. */
async function openCompetencesFromNow(db: Db, userId: string): Promise<string[]> {
  const cur = currentCompetence();
  const rows = await db.transaction.findMany({
    where: { userId, competence: { gte: cur } },
    distinct: ["competence"],
    select: { competence: true },
  });
  return Array.from(new Set([cur, ...rows.map((r) => r.competence)])).sort();
}

/** Cria o lançamento PENDING da regra nas competências em que ele ainda não existe. */
async function materializeRule(db: Db, userId: string, ruleId: string) {
  const rule = await db.recurringRule.findFirst({ where: { id: ruleId, userId } });
  if (!rule || !rule.active) return;
  const competences = await openCompetencesFromNow(db, userId);
  for (const competence of competences) {
    const exists = await db.transaction.count({ where: { userId, competence, recurringRuleId: ruleId } });
    if (exists > 0) continue;
    const drafts = projectRecurring({
      competence,
      rules: [rule as unknown as RuleInput],
      existingRuleIds: new Set(),
    });
    if (drafts.length > 0) {
      await db.transaction.createMany({ data: drafts.map((d) => draftToCreateData(userId, d)) });
    }
    if (rule.type === "INCOME") await syncTithe(db, userId, competence);
  }
}

/**
 * RN17: lançamentos pagos (PAID) nunca são tocados. Os pendentes de competências futuras
 * seguem a regra; o pendente da competência atual só muda se o usuário escolher.
 */
async function pendingToTouch(db: Db, userId: string, ruleId: string, includeCurrent: boolean) {
  const cur = currentCompetence();
  return db.transaction.findMany({
    where: {
      userId,
      recurringRuleId: ruleId,
      status: "PENDING",
      competence: includeCurrent ? { gte: cur } : { gt: cur },
    },
    select: { id: true, competence: true },
  });
}

async function checkCategory(userId: string, categoryId: string | null) {
  if (!categoryId) return true;
  return (await prisma.category.count({ where: { id: categoryId, userId } })) > 0;
}

export async function createRuleAction(input: RuleFormInput): Promise<ActionResult> {
  const userId = await requireUserId();
  const parsed = ruleSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  const d = parsed.data;
  if (!(await checkCategory(userId, d.categoryId))) return { ok: false, error: "Categoria não encontrada." };

  await prisma.$transaction(async (db) => {
    const rule = await db.recurringRule.create({
      data: {
        userId,
        title: d.title,
        amountCents: d.amountCents,
        type: d.type,
        budgetGroup: d.type === "INCOME" ? "GOALS" : d.budgetGroup,
        paymentMethod: d.paymentMethod,
        categoryId: d.type === "EXPENSE" ? d.categoryId : null,
        dayOfMonth: d.dayOfMonth,
        frequency: "MONTHLY",
        incideDizimo: d.type === "INCOME" ? d.incideDizimo : false,
      },
    });
    await materializeRule(db, userId, rule.id);
  });
  refresh();
  return { ok: true };
}

export async function updateRuleAction(
  id: string,
  input: RuleFormInput,
  applyToCurrentPending: boolean,
): Promise<ActionResult> {
  const userId = await requireUserId();
  const parsed = ruleSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  const d = parsed.data;
  const rule = await prisma.recurringRule.findFirst({ where: { id, userId } });
  if (!rule) return { ok: false, error: "Conta fixa não encontrada." };
  if (rule.type !== d.type) return { ok: false, error: "Não é possível trocar entre receita e despesa." };
  if (!(await checkCategory(userId, d.categoryId))) return { ok: false, error: "Categoria não encontrada." };

  await prisma.$transaction(async (db) => {
    const isIncome = rule.type === "INCOME";
    await db.recurringRule.update({
      where: { id },
      data: {
        title: d.title,
        amountCents: d.amountCents,
        budgetGroup: isIncome ? "GOALS" : d.budgetGroup,
        paymentMethod: d.paymentMethod,
        categoryId: isIncome ? null : d.categoryId,
        dayOfMonth: d.dayOfMonth,
        incideDizimo: isIncome ? d.incideDizimo : false,
      },
    });

    const pending = await pendingToTouch(db, userId, id, applyToCurrentPending);
    for (const tx of pending) {
      await db.transaction.update({
        where: { id: tx.id },
        data: {
          title: d.title,
          amountCents: d.amountCents,
          budgetGroup: isIncome ? "GOALS" : d.budgetGroup,
          paymentMethod: d.paymentMethod,
          categoryId: isIncome ? null : d.categoryId,
          dueDate: toDbDate(dueDateFor(tx.competence, d.dayOfMonth)),
          incideDizimo: isIncome ? d.incideDizimo : false,
        },
      });
    }
    if (isIncome) {
      for (const c of new Set(pending.map((p) => p.competence))) await syncTithe(db, userId, c);
    }
  });
  refresh();
  return { ok: true };
}

export async function setRuleActiveAction(
  id: string,
  active: boolean,
  applyToCurrentPending: boolean,
): Promise<ActionResult> {
  const userId = await requireUserId();
  const rule = await prisma.recurringRule.findFirst({ where: { id, userId } });
  if (!rule) return { ok: false, error: "Conta fixa não encontrada." };

  await prisma.$transaction(async (db) => {
    await db.recurringRule.update({ where: { id }, data: { active } });
    if (active) {
      await materializeRule(db, userId, id);
      return;
    }
    const pending = await pendingToTouch(db, userId, id, applyToCurrentPending);
    if (pending.length > 0) {
      await db.transaction.deleteMany({ where: { id: { in: pending.map((p) => p.id) } } });
    }
    if (rule.type === "INCOME") {
      for (const c of new Set(pending.map((p) => p.competence))) await syncTithe(db, userId, c);
    }
  });
  refresh();
  return { ok: true };
}

export async function deleteRuleAction(id: string, applyToCurrentPending: boolean): Promise<ActionResult> {
  const userId = await requireUserId();
  const rule = await prisma.recurringRule.findFirst({ where: { id, userId } });
  if (!rule) return { ok: false, error: "Conta fixa não encontrada." };

  await prisma.$transaction(async (db) => {
    const pending = await pendingToTouch(db, userId, id, applyToCurrentPending);
    if (pending.length > 0) {
      await db.transaction.deleteMany({ where: { id: { in: pending.map((p) => p.id) } } });
    }
    // Os lançamentos já pagos ficam no histórico (recurring_rule_id vira NULL).
    await db.recurringRule.delete({ where: { id } });
    if (rule.type === "INCOME") {
      for (const c of new Set(pending.map((p) => p.competence))) await syncTithe(db, userId, c);
    }
  });
  refresh();
  return { ok: true };
}
