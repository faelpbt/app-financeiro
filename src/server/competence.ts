import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { currentCompetence, fromDbDate, toDbDate } from "@/lib/competence";
import { planTitheSync, projectRecurring } from "@/lib/engines/projection-engine";
import type { RuleInput, TxDraft } from "@/lib/engines/types";
import { projectAnnualRules } from "@/server/annual-core";
import { projectDebtInstallments } from "@/server/debts-core";
import { projectGoalContributions } from "@/server/goals-core";
import { refreshEmergencyReserve } from "@/server/reserve";

type Db = Prisma.TransactionClient;

export function draftToCreateData(userId: string, d: TxDraft): Prisma.TransactionUncheckedCreateInput {
  return {
    userId,
    title: d.title,
    amountCents: d.amountCents,
    type: d.type,
    budgetGroup: d.budgetGroup,
    paymentMethod: d.paymentMethod,
    status: d.status,
    competence: d.competence,
    dueDate: toDbDate(d.dueDate),
    categoryId: d.categoryId ?? null,
    recurringRuleId: d.recurringRuleId ?? null,
    incomeSource: d.incomeSource ?? null,
    incideDizimo: d.incideDizimo,
    incideAlocacao: d.incideAlocacao,
  };
}

/** RN01: recalcula o dízimo automático da competência. Chamar após criar/editar/excluir receitas. */
export async function syncTithe(db: Db, userId: string, competence: string) {
  const incomes = await db.transaction.findMany({
    where: { userId, competence, type: "INCOME" },
    select: { amountCents: true, incideDizimo: true, dueDate: true },
  });
  const existing = await db.transaction.findFirst({
    where: { userId, competence, budgetGroup: "TITHE" },
    select: { id: true, amountCents: true, isManualOverride: true },
  });

  const plan = planTitheSync({
    competence,
    incomes: incomes.map((i) => ({
      amountCents: i.amountCents,
      incideDizimo: i.incideDizimo,
      dueDate: fromDbDate(i.dueDate),
    })),
    existing,
  });

  if (plan.action === "create") {
    await db.transaction.create({ data: draftToCreateData(userId, plan.draft) });
  } else if (plan.action === "update") {
    await db.transaction.update({ where: { id: plan.id }, data: { amountCents: plan.amountCents } });
  } else if (plan.action === "delete") {
    await db.transaction.delete({ where: { id: plan.id } });
  }
}

/**
 * Abertura de competência (fluxo crítico 1): se ainda não há lançamentos gerados por
 * recorrência no mês, cria as projeções PENDING das regras ativas e recalcula o dízimo.
 */
export async function ensureCompetence(userId: string, competence: string) {
  await prisma.$transaction(async (db) => {
    const alreadyProjected = await db.transaction.count({
      where: { userId, competence, recurringRuleId: { not: null }, recurringRule: { is: { frequency: "MONTHLY" } } },
    });

    if (alreadyProjected === 0) {
      const rules = await db.recurringRule.findMany({ where: { userId, active: true } });
      const drafts = projectRecurring({
        competence,
        rules: rules as unknown as RuleInput[],
        existingRuleIds: new Set(),
      });
      if (drafts.length > 0) {
        await db.transaction.createMany({ data: drafts.map((d) => draftToCreateData(userId, d)) });
      }
    }

    await syncTithe(db, userId, competence);
    if (competence === currentCompetence()) await refreshEmergencyReserve(db, userId, competence);
    await projectGoalContributions(db, userId, competence);
    await projectDebtInstallments(db, userId, competence);
    await projectAnnualRules(db, userId, competence);
  });
}
