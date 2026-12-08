import type { Prisma } from "@prisma/client";
import { currentCompetence, toDbDate } from "@/lib/competence";
import { goalStatusFor } from "@/lib/engines/goal-engine";
import { dueDateFor } from "@/lib/engines/projection-engine";

type Db = Prisma.TransactionClient;

/** Dia do mês em que a previsão do aporte mensal é lançada. */
export const GOAL_FORECAST_DAY = 5;

/** RN05: soma (ou subtrai) do saldo da meta e atualiza o status (Concluída/Ativa) na mesma transação. */
export async function applyGoalDelta(db: Db, goalId: string, delta: number) {
  if (delta === 0) return;
  const goal = await db.financialGoal.findUnique({ where: { id: goalId } });
  if (!goal) return;
  const next = Math.max(0, goal.currentAmountCents + delta);
  await db.financialGoal.update({
    where: { id: goalId },
    data: { currentAmountCents: next, status: goalStatusFor(next, goal.targetAmountCents) },
  });
}

function forecastData(userId: string, goal: { id: string; title: string; monthlyContributionCents: number }, competence: string) {
  return {
    userId,
    goalId: goal.id,
    title: `Aporte: ${goal.title}`,
    amountCents: goal.monthlyContributionCents,
    type: "EXPENSE" as const,
    budgetGroup: "GOALS" as const,
    paymentMethod: "PIX" as const,
    status: "PENDING" as const,
    competence,
    dueDate: toDbDate(dueDateFor(competence, GOAL_FORECAST_DAY)),
    incideDizimo: false,
    incideAlocacao: false,
  };
}

/**
 * RF07: na abertura da competência (vigente ou futura), gera a previsão PENDING do aporte mensal de
 * cada meta ativa. Só roda quando a competência ainda não tem nenhum lançamento de meta.
 */
export async function projectGoalContributions(db: Db, userId: string, competence: string) {
  if (competence < currentCompetence()) return;
  const exists = await db.transaction.count({
    where: { userId, competence, goalId: { not: null }, goal: { is: { isSinkingFundGoal: false } } },
  });
  if (exists > 0) return;
  const goals = await db.financialGoal.findMany({
    where: { userId, status: "ACTIVE", isSinkingFundGoal: false, monthlyContributionCents: { gt: 0 } },
  });
  if (goals.length === 0) return;
  await db.transaction.createMany({ data: goals.map((g) => forecastData(userId, g, competence)) });
}

/** Cria a previsão de uma meta recém-criada nas competências já abertas (da vigente em diante). */
export async function materializeGoalForecast(db: Db, userId: string, goalId: string) {
  const goal = await db.financialGoal.findFirst({ where: { id: goalId, userId } });
  if (!goal || goal.status !== "ACTIVE" || goal.isSinkingFundGoal || goal.monthlyContributionCents <= 0) return;
  const cur = currentCompetence();
  const rows = await db.transaction.findMany({
    where: { userId, competence: { gte: cur } },
    distinct: ["competence"],
    select: { competence: true },
  });
  const competences = Array.from(new Set([cur, ...rows.map((r) => r.competence)])).sort();
  for (const competence of competences) {
    const exists = await db.transaction.count({ where: { userId, competence, goalId } });
    if (exists === 0) await db.transaction.create({ data: forecastData(userId, goal, competence) });
  }
}
