import { PageHeader } from "@/components/page-header";
import { ExtraIncomeCard, type ExtraIncomeStats } from "@/components/goals/extra-income-card";
import { GoalsView, type GoalSummary } from "@/components/goals/goals-view";
import { prisma } from "@/lib/db";
import { currentCompetence } from "@/lib/competence";
import { extraCashAvailableCents } from "@/lib/engines/budget-engine";
import { goalProgress } from "@/lib/engines/goal-engine";
import {
  achievementPercent,
  netOfTithe,
  periodCompetences,
  realIncreasePercent,
  resolveTargetCents,
  type PeriodView,
} from "@/lib/engines/income-goal-engine";
import { requireUserId } from "@/server/auth";
import { ensureCompetence } from "@/server/competence";
import { getMonthTransactions } from "@/server/month";

const PERIODS: Record<string, PeriodView> = { month: "MONTH", quarter: "QUARTER", semester: "SEMESTER", year: "YEAR" };

export default async function MetasPage({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const { p } = await searchParams;
  const period: PeriodView = (p && PERIODS[p]) || "MONTH";
  const userId = await requireUserId();
  const competence = currentCompetence();
  await ensureCompetence(userId, competence);
  const comps = periodCompetences(period, competence);

  const [goals, month, incomeGoal, periodIncomes] = await Promise.all([
    prisma.financialGoal.findMany({
      where: { userId },
      orderBy: [{ isEmergencyFund: "desc" }, { title: "asc" }],
    }),
    getMonthTransactions(userId, competence),
    prisma.extraIncomeGoal.findFirst({ where: { userId, active: true }, orderBy: { createdAt: "asc" } }),
    prisma.transaction.findMany({
      where: { userId, type: "INCOME", incomeSource: "EXTRA_INCOME", competence: { in: comps } },
      select: { id: true, amountCents: true, status: true, incideDizimo: true },
    }),
  ]);

  const received = periodIncomes.filter((t) => t.status === "PAID");
  const funded = received.length
    ? await prisma.transaction.aggregate({
        where: { userId, type: "EXPENSE", fundedByTransactionId: { in: received.map((t) => t.id) } },
        _sum: { amountCents: true },
      })
    : null;

  const salaryMonthly = month
    .filter((t) => t.type === "INCOME" && t.incomeSource === "FIXED_SALARY")
    .reduce((s, t) => s + t.amountCents, 0);
  const extraGross = received.reduce((s, t) => s + t.amountCents, 0);
  const extraNet = received.reduce((s, t) => s + netOfTithe(t.amountCents, t.incideDizimo), 0);
  const directed = funded?._sum.amountCents ?? 0;
  const target = incomeGoal
    ? resolveTargetCents(
        {
          mode: incomeGoal.targetMode,
          targetAmountCents: incomeGoal.targetAmountCents,
          targetPercentage: incomeGoal.targetPercentage ? Number(incomeGoal.targetPercentage) : null,
        },
        salaryMonthly,
        comps.length,
      )
    : null;

  const stats: ExtraIncomeStats = {
    period,
    months: comps.length,
    salaryCents: salaryMonthly,
    extraGrossCents: extraGross,
    extraNetCents: extraNet,
    directedCents: directed,
    undirectedCents: Math.max(0, extraNet - directed),
    projects: received.length,
    targetCents: target,
    achievementPct: target !== null ? achievementPercent(extraGross, target) : 0,
    realIncreasePct: realIncreasePercent(extraGross, salaryMonthly * comps.length),
  };

  const list: GoalSummary[] = goals.map((g) => {
    const prog = goalProgress({
      targetCents: g.targetAmountCents,
      currentCents: g.currentAmountCents,
      monthlyCents: g.monthlyContributionCents,
    });
    return {
      id: g.id,
      title: g.title,
      targetCents: g.targetAmountCents,
      currentCents: g.currentAmountCents,
      monthlyCents: g.monthlyContributionCents,
      emergency: g.isEmergencyFund,
      sinking: g.isSinkingFundGoal,
      targetAuto: g.isTargetAuto,
      completed: g.status === "COMPLETED",
      pct: prog.pct,
      remainingCents: prog.remainingCents,
      monthsLeft: prog.monthsLeft,
    };
  });

  return (
    <>
      <PageHeader title="Metas" />
    <div className="mx-auto max-w-5xl space-y-4 p-4 md:p-8">
      <GoalsView goals={list} competence={competence} extraCashCents={extraCashAvailableCents(month)} />
      <ExtraIncomeCard
        goal={
          incomeGoal
            ? {
                mode: incomeGoal.targetMode,
                targetAmountCents: incomeGoal.targetAmountCents,
                targetPercentage: incomeGoal.targetPercentage ? Number(incomeGoal.targetPercentage) : null,
                targetProjectsCount: incomeGoal.targetProjectsCount,
              }
            : null
        }
        stats={stats}
      />
    </div>
    </>
  );
}
