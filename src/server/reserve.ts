import type { Prisma } from "@prisma/client";
import { addMonths } from "@/lib/competence";
import {
  calculateEmergencyReserve,
  calculateEssentialCost,
  computeAllocation,
} from "@/lib/engines/budget-engine";

type Db = Prisma.TransactionClient;

/**
 * RN19: enquanto isTargetAuto = true, a meta da Reserva de Emergência é recalculada
 * (meses mínimos × custo essencial) a cada abertura da competência vigente, e o aporte
 * mensal sugerido acompanha.
 */
export async function refreshEmergencyReserve(db: Db, userId: string, competence: string) {
  const goal = await db.financialGoal.findFirst({
    where: { userId, isEmergencyFund: true, isTargetAuto: true },
  });
  if (!goal) return;

  const settings = await db.userSettings.findUnique({ where: { userId } });
  const months = settings?.minEmergencyMonths ?? 3;

  const incomes = await db.transaction.findMany({
    where: { userId, competence, type: "INCOME" },
    select: { amountCents: true, incideDizimo: true, incideAlocacao: true },
  });
  const baseCents = computeAllocation(incomes).baseCents;

  // Gasto NEEDS (sem parcelas de dívidas) das 3 competências anteriores; só entram meses com dados.
  const previousNeedsCents: number[] = [];
  for (let i = 1; i <= 3; i++) {
    const agg = await db.transaction.aggregate({
      where: { userId, competence: addMonths(competence, -i), type: "EXPENSE", budgetGroup: "NEEDS", debtId: null },
      _sum: { amountCents: true },
    });
    const total = agg._sum.amountCents ?? 0;
    if (total > 0) previousNeedsCents.push(total);
  }

  const rules = await db.recurringRule.findMany({
    where: { userId, active: true, type: "EXPENSE", budgetGroup: "NEEDS" },
    select: { amountCents: true, frequency: true },
  });

  if (baseCents === 0 && previousNeedsCents.length === 0 && rules.length === 0) return;

  const essential = calculateEssentialCost({
    previousNeedsCents,
    activeNeedsRules: rules,
    allocableBaseCents: baseCents,
  });
  const reserve = calculateEmergencyReserve({
    essentialCostCents: essential.cents,
    minEmergencyMonths: months,
    currentCents: goal.currentAmountCents,
    allocableBaseCents: baseCents,
  });

  if (
    reserve.targetCents !== goal.targetAmountCents ||
    reserve.suggestedMonthlyCents !== goal.monthlyContributionCents
  ) {
    await db.financialGoal.update({
      where: { id: goal.id },
      data: { targetAmountCents: reserve.targetCents, monthlyContributionCents: reserve.suggestedMonthlyCents },
    });
  }
}
