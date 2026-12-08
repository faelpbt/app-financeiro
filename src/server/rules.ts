"use server";

import type { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { currentCompetence, toDbDate } from "@/lib/competence";
import { goalStatusFor } from "@/lib/engines/goal-engine";
import { projectRecurring, dueDateFor } from "@/lib/engines/projection-engine";
import { monthlyProvisionCents } from "@/lib/engines/sinking-engine";
import type { RuleInput } from "@/lib/engines/types";
import { requireUserId } from "@/server/auth";
import { materializeAnnual } from "@/server/annual-core";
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
  /** ANNUAL = despesa sazonal/anual com fundo de provisão (RN16). */
  frequency: z.enum(["MONTHLY", "ANNUAL"]).default("MONTHLY"),
  referenceMonth: z.number().int().min(1).max(12).nullable().optional(),
  /** Saldo que já existe guardado para a despesa anual (só na criação). */
  initialFundCents: z.number().int().min(0).optional(),
});

export type RuleFormInput = z.input<typeof ruleSchema>;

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
  if (rule.frequency === "ANNUAL") return materializeAnnual(db, userId, ruleId);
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

  if (d.frequency === "ANNUAL") {
    if (d.type !== "EXPENSE") return { ok: false, error: "Só despesas podem ser anuais." };
    if (!d.referenceMonth) return { ok: false, error: "Informe o mês de vencimento." };
    const initial = d.initialFundCents ?? 0;
    await prisma.$transaction(async (db) => {
      const fund = await db.financialGoal.create({
        data: {
          userId,
          title: `Provisão: ${d.title}`.slice(0, 60),
          targetAmountCents: d.amountCents,
          currentAmountCents: initial,
          monthlyContributionCents: monthlyProvisionCents(d.amountCents),
          status: goalStatusFor(initial, d.amountCents),
          isSinkingFundGoal: true,
          isTargetAuto: false,
        },
      });
      const rule = await db.recurringRule.create({
        data: {
          userId,
          title: d.title,
          amountCents: d.amountCents,
          type: "EXPENSE",
          budgetGroup: d.budgetGroup,
          paymentMethod: d.paymentMethod,
          categoryId: d.categoryId,
          dayOfMonth: d.dayOfMonth,
          frequency: "ANNUAL",
          referenceMonth: d.referenceMonth,
          isSinkingFund: true,
          linkedGoalId: fund.id,
          incideDizimo: false,
        },
      });
      await materializeAnnual(db, userId, rule.id);
    });
    refresh();
    return { ok: true };
  }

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

  if (rule.frequency === "ANNUAL") {
    if (!d.referenceMonth) return { ok: false, error: "Informe o mês de vencimento." };
    await prisma.$transaction(async (db) => {
      await db.recurringRule.update({
        where: { id },
        data: {
          title: d.title,
          amountCents: d.amountCents,
          budgetGroup: d.budgetGroup,
          paymentMethod: d.paymentMethod,
          categoryId: d.categoryId,
          dayOfMonth: d.dayOfMonth,
          referenceMonth: d.referenceMonth,
        },
      });
      if (rule.linkedGoalId) {
        const fund = await db.financialGoal.findUnique({ where: { id: rule.linkedGoalId } });
        if (fund) {
          await db.financialGoal.update({
            where: { id: fund.id },
            data: {
              title: `Provisão: ${d.title}`.slice(0, 60),
              targetAmountCents: d.amountCents,
              monthlyContributionCents: monthlyProvisionCents(d.amountCents),
              status: goalStatusFor(fund.currentAmountCents, d.amountCents),
            },
          });
        }
      }
      // Provisões/pagamentos pendentes são refeitos com os novos dados; os pagos ficam no histórico.
      const pending = await pendingToTouch(db, userId, id, applyToCurrentPending);
      if (pending.length > 0) await db.transaction.deleteMany({ where: { id: { in: pending.map((p) => p.id) } } });
      await materializeAnnual(db, userId, id);
    });
    refresh();
    return { ok: true };
  }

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
    // Fundo zerado some junto com a conta; com saldo, continua como meta comum para não perder o dinheiro
    // guardado. O histórico pago permanece (recurring_rule_id e goal_id viram NULL).
    await db.recurringRule.delete({ where: { id } });
    if (rule.frequency === "ANNUAL" && rule.linkedGoalId) {
      const fund = await db.financialGoal.findUnique({ where: { id: rule.linkedGoalId } });
      if (fund && fund.currentAmountCents <= 0) {
        await db.transaction.deleteMany({ where: { userId, goalId: fund.id, status: "PENDING" } });
        await db.financialGoal.delete({ where: { id: fund.id } });
      } else if (fund) {
        await db.financialGoal.update({ where: { id: fund.id }, data: { isSinkingFundGoal: false } });
      }
    }
    if (rule.type === "INCOME") {
      for (const c of new Set(pending.map((p) => p.competence))) await syncTithe(db, userId, c);
    }
  });
  refresh();
  return { ok: true };
}
