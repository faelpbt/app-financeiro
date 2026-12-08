import { prisma } from "@/lib/db";
import { addMonths, currentCompetence } from "@/lib/competence";
import { calculateEssentialCost, computeAllocation } from "@/lib/engines/budget-engine";
import { availableLimit } from "@/lib/engines/card-engine";
import { debtEndCompetence, installmentAmountFor, installmentNumberFor } from "@/lib/engines/debt-engine";
import { PLANNER_HORIZON_MONTHS, type PlannerInput } from "@/lib/engines/installment-planner-engine";
import { variableMonthlyAverage } from "@/lib/engines/forecast-engine";
import { variableSpends } from "@/lib/engines/spending-engine";
import { getTransactionsForCompetences } from "@/server/month";

/** Reúne os dados do usuário que o planejador de parcelamentos (RN15) precisa. */
export async function getPlannerInput(userId: string): Promise<PlannerInput> {
  const current = currentCompetence();
  const prevComps = [1, 2, 3].map((n) => addMonths(current, -n));
  const horizon = Array.from({ length: PLANNER_HORIZON_MONTHS + 24 }, (_, i) => addMonths(current, i));

  const [rules, settings, reserve, cards, pendingCard, debts, prevTxs] = await Promise.all([
    prisma.recurringRule.findMany({ where: { userId, active: true } }),
    prisma.userSettings.findUnique({ where: { userId } }),
    prisma.financialGoal.findFirst({ where: { userId, isEmergencyFund: true } }),
    prisma.creditCard.findMany({ where: { userId, active: true } }),
    prisma.transaction.findMany({
      where: { userId, status: "PENDING", cardId: { not: null } },
      select: { cardId: true, competence: true, amountCents: true, installmentTotal: true },
    }),
    prisma.debt.findMany({ where: { userId, status: "OPEN" } }),
    getTransactionsForCompetences(userId, prevComps),
  ]);

  // Renda alocável: salário recorrente (renda extra não entra) menos o dízimo.
  const allocableCents = computeAllocation(
    rules
      .filter((r) => r.type === "INCOME" && r.frequency === "MONTHLY")
      .map((r) => ({ amountCents: r.amountCents, incideDizimo: r.incideDizimo, incideAlocacao: true })),
  ).baseCents;

  // Contas fixas: despesas recorrentes (anuais a 1/12), sem os aportes voluntários em metas.
  const fixedMonthlyCents = rules
    .filter((r) => r.type === "EXPENSE" && !(r.linkedGoalId && r.frequency === "MONTHLY"))
    .reduce((a, r) => a + (r.frequency === "ANNUAL" ? Math.round(r.amountCents / 12) : r.amountCents), 0);

  const variableAvgCents = variableMonthlyAverage(
    prevComps.map((c) => variableSpends(prevTxs.filter((t) => t.competence === c)).reduce((a, t) => a + t.amountCents, 0)),
  );

  // Parcelas vigentes: compras parceladas no cartão (já lançadas) + parcelas restantes de dívidas.
  const existing: Record<string, number> = {};
  for (const t of pendingCard) {
    if ((t.installmentTotal ?? 0) > 1 && t.competence >= current) {
      existing[t.competence] = (existing[t.competence] ?? 0) + t.amountCents;
    }
  }
  for (const d of debts) {
    const end = debtEndCompetence(d.startCompetence, d.totalInstallments);
    for (const c of horizon) {
      if (c > end) break;
      const n = installmentNumberFor(d.startCompetence, d.totalInstallments, c);
      if (n !== null && n > d.paidInstallments) existing[c] = (existing[c] ?? 0) + installmentAmountFor(d, n);
    }
  }

  // Custo essencial (RN19) para o piso da reserva de emergência.
  const previousNeedsCents = prevComps
    .map((c) =>
      prevTxs
        .filter((t) => t.competence === c && t.type === "EXPENSE" && t.budgetGroup === "NEEDS" && t.debtId === null)
        .reduce((a, t) => a + t.amountCents, 0),
    )
    .filter((v) => v > 0);
  const essential = calculateEssentialCost({
    previousNeedsCents,
    activeNeedsRules: rules.filter((r) => r.type === "EXPENSE" && r.budgetGroup === "NEEDS"),
    allocableBaseCents: allocableCents,
  });

  const unpaidByCard = new Map<string, number>();
  for (const t of pendingCard) unpaidByCard.set(t.cardId as string, (unpaidByCard.get(t.cardId as string) ?? 0) + t.amountCents);
  const available = cards.map((c) => availableLimit({ limitCents: c.limitCents, unpaidCents: unpaidByCard.get(c.id) ?? 0 }));

  return {
    currentCompetence: current,
    allocableCents,
    fixedMonthlyCents,
    variableAvgCents,
    marginCents: settings?.minSafetyMarginCents ?? 0,
    maxCommitmentPct: settings?.maxInstallmentCommitmentPct ?? 30,
    existingParcelsCents: existing,
    reserve: {
      present: !!reserve,
      currentCents: reserve?.currentAmountCents ?? 0,
      monthlyContributionCents: reserve?.monthlyContributionCents ?? 0,
      floorCents: (settings?.minEmergencyMonths ?? 3) * essential.cents,
    },
    cardAvailableCents: available.length > 0 ? Math.max(...available) : null,
  };
}
