import { RankBars } from "@/components/analises/rank-bars";
import { FlowChart, SplitChart } from "@/components/charts/dashboard-charts";
import { IncomeMixChart } from "@/components/charts/income-mix-chart";
import Link from "next/link";
import { MonthNav } from "@/components/month-nav";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { prisma } from "@/lib/db";
import { InstallmentPlanner } from "@/components/forecast/installment-planner";
import { ClosingForecast } from "@/components/forecast/closing-forecast";
import { addMonths, competenceLabel, currentCompetence, isValidCompetence, todayBelem } from "@/lib/competence";
import { forecastClosing, monthProgress, variableMonthlyAverage } from "@/lib/engines/forecast-engine";
import { cn } from "@/lib/utils";
import {
  PERIOD_LABEL,
  achievementPercent,
  incomeMix,
  periodCompetences,
  realIncreasePercent,
  resolveTargetCents,
  summarizeExtraIncome,
  type PeriodView,
} from "@/lib/engines/income-goal-engine";
import {
  computeAllocation,
  extraCashAvailableCents,
  groupUsage,
  savingsRatePct,
  summarizeMonth,
} from "@/lib/engines/budget-engine";
import { netSavingsCents } from "@/lib/engines/goal-engine";
import { rankSpending, variableSpends } from "@/lib/engines/spending-engine";
import { formatBRL } from "@/lib/money";
import { requireUserId } from "@/server/auth";
import { ensureCompetence } from "@/server/competence";
import { getPlannerInput } from "@/server/planner";
import { getCategories, getTransactionsForCompetences } from "@/server/month";

const VIEWS: PeriodView[] = ["MONTH", "QUARTER", "SEMESTER", "YEAR"];
const chip = (active: boolean) =>
  cn("rounded-full border px-3 py-1.5 text-sm transition-colors", active ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-accent");
const MONTH_SHORT = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

const GROUP_LABEL = { NEEDS: "Necessidades", LIFESTYLE: "Estilo de vida", GOALS: "Objetivos" } as const;
const GROUP_COLOR = { NEEDS: "#0ea5e9", LIFESTYLE: "#f59e0b", GOALS: "#10b981" } as const;

function Kpi({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: "good" | "bad" }) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className={`text-lg font-semibold ${tone === "good" ? "text-primary" : tone === "bad" ? "text-destructive" : ""}`}>
          {value}
        </p>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  );
}

export default async function HomePage({ searchParams }: { searchParams: Promise<{ m?: string; p?: string }> }) {
  const { m, p } = await searchParams;
  const view: PeriodView = VIEWS.includes(p as PeriodView) ? (p as PeriodView) : "MONTH";
  const competence = m && isValidCompetence(m) ? m : currentCompetence();
  const userId = await requireUserId();

  await ensureCompetence(userId, competence);
  const comps = periodCompetences(view, competence);
  const prevComps = [1, 2, 3].map((n) => addMonths(competence, -n));
  const [txs, reserve, sinkingGoals, incomeGoal, userSettings, prevTxs] = await Promise.all([
    getTransactionsForCompetences(userId, comps),
    prisma.financialGoal.findFirst({ where: { userId, isEmergencyFund: true } }),
    prisma.financialGoal.findMany({ where: { userId, isSinkingFundGoal: true }, select: { id: true } }),
    prisma.extraIncomeGoal.findFirst({ where: { userId, active: true }, orderBy: { createdAt: "asc" } }),
    prisma.userSettings.findUnique({ where: { userId }, select: { minSafetyMarginCents: true } }),
    view === "MONTH" ? getTransactionsForCompetences(userId, prevComps) : Promise.resolve([]),
  ]);

  const plannerInput = view === "MONTH" ? await getPlannerInput(userId) : null;
  const summary = summarizeMonth(txs);
  const allocation = computeAllocation(txs.filter((t) => t.type === "INCOME"));
  const usage = groupUsage(txs, allocation);
  const categoryUsage = (await getCategories(userId))
    .filter((c) => c.monthlyLimitCents !== null)
    .map((c) => ({
      id: c.id,
      name: c.name,
      strict: c.strictLimit,
      limitCents: (c.monthlyLimitCents as number) * comps.length,
      usedCents: txs.filter((t) => t.type === "EXPENSE" && t.categoryId === c.id).reduce((a, t) => a + t.amountCents, 0),
    }));
  const caixaExtra = extraCashAvailableCents(txs);
  const savedCents = netSavingsCents(txs, new Set(sinkingGoals.map((g) => g.id)));
  const savingsRate = savingsRatePct(savedCents, summary.rendaLiquidaCents);
  const topSpending = rankSpending(variableSpends(txs), [], "item").items.slice(0, 5);
  const empty = txs.length === 0;
  const forecast =
    view === "MONTH"
      ? forecastClosing({
          allocableCents: allocation.baseCents,
          txs,
          variableMonthlyAvgCents: variableMonthlyAverage(
            prevComps.map((c) => variableSpends(prevTxs.filter((t) => t.competence === c)).reduce((a, t) => a + t.amountCents, 0)),
          ),
          marginCents: userSettings?.minSafetyMarginCents ?? 0,
          ...monthProgress(competence, todayBelem()),
        })
      : null;
  const isMonth = view === "MONTH";
  const periodWord = isMonth ? "do mês" : "do período";

  const mix = incomeMix(txs, comps);
  const extra = summarizeExtraIncome(txs, comps);
  const avgSalary = extra.salaryMonths > 0 ? Math.round(extra.salaryCents / extra.salaryMonths) : 0;
  const targetCents = incomeGoal
    ? resolveTargetCents(
        {
          mode: incomeGoal.targetMode,
          targetAmountCents: incomeGoal.targetAmountCents,
          targetPercentage: incomeGoal.targetPercentage === null ? null : Number(incomeGoal.targetPercentage),
        },
        avgSalary,
        comps.length,
      )
    : 0;
  const mixData = mix.map((x) => ({ ...x, label: MONTH_SHORT[Number(x.competence.slice(5, 7)) - 1] }));
  const periodTitle = isMonth ? null : `${comps[0]} a ${comps[comps.length - 1]}`;
  const qs = (next: PeriodView) => `/?p=${next}&m=${competence}`;

  const flow = [
    { name: "Receitas", value: summary.receitaTotalCents, color: "#047857" },
    { name: "Dízimo", value: summary.dizimoCents, color: "#8b5cf6" },
    { name: "Saídas", value: summary.saidasCents, color: "#dc2626" },
    { name: "Saldo livre", value: Math.max(0, summary.saldoLivreCents), color: "#0ea5e9" },
  ];
  const split = usage.map((u) => ({ name: GROUP_LABEL[u.group], value: u.usedCents, color: GROUP_COLOR[u.group] }));
  const reservePct = reserve && reserve.targetAmountCents > 0 ? Math.min(100, (reserve.currentAmountCents / reserve.targetAmountCents) * 100) : 0;

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Início</h1>
        <MonthNav competence={competence} basePath={`/?p=${view}`} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {VIEWS.map((v) => (
          <Link key={v} href={qs(v)} className={chip(view === v)}>{PERIOD_LABEL[v]}</Link>
        ))}
        {periodTitle && (
          <span className="text-sm text-muted-foreground">
            {competenceLabel(comps[0])} a {competenceLabel(comps[comps.length - 1])}
          </span>
        )}
      </div>

      {empty && (
        <Card>
          <CardContent className="p-6 text-center text-sm text-muted-foreground">
            Nenhum lançamento neste período ainda. Use o botão + para registrar sua primeira receita ou despesa.
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <Kpi
          label="Receita total"
          value={formatBRL(summary.receitaTotalCents)}
          hint={`Salário ${formatBRL(summary.salarioCents)} · extra ${formatBRL(summary.rendaExtraCents)}`}
        />
        <Kpi label="Renda líquida" value={formatBRL(summary.rendaLiquidaCents)} hint={`Dízimo ${formatBRL(summary.dizimoCents)}`} />
        <Kpi
          label="Saídas"
          value={formatBRL(summary.saidasCents)}
          hint={`Pagas ${formatBRL(summary.saidasPagasCents)} · pendentes ${formatBRL(summary.saidasPendentesCents)}`}
        />
        <Kpi
          label="Saldo livre"
          value={formatBRL(summary.saldoLivreCents)}
          tone={summary.saldoLivreCents < 0 ? "bad" : "good"}
        />
        <Kpi label="Renda alocável (base 50/30/20)" value={formatBRL(allocation.baseCents)} hint="Salário após o dízimo" />
        <Kpi
          label="Taxa de poupança real"
          value={`${savingsRate.toFixed(1).replace(".", ",")}%`}
          hint={`Meta 20% · guardado ${formatBRL(savedCents)}`}
          tone={savingsRate >= 20 ? "good" : undefined}
        />
        <Kpi label="Caixa extra disponível" value={formatBRL(caixaExtra)} hint={caixaExtra === 0 ? "Nada a direcionar" : "Renda extra recebida"} />
      </div>

      {forecast && <ClosingForecast forecast={forecast} />}
      {plannerInput && <InstallmentPlanner input={plannerInput} />}

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">Receitas × saídas</CardTitle></CardHeader>
          <CardContent><FlowChart data={flow} /></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">Distribuição dos gastos</CardTitle></CardHeader>
          <CardContent><SplitChart data={split} /></CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base">Salário vs. renda extra</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <IncomeMixChart data={mixData} />
          <div className="grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
            <div>
              <p className="text-xs text-muted-foreground">Renda extra recebida</p>
              <p className="font-semibold">{formatBRL(extra.extraGrossCents)}</p>
              <p className="text-xs text-muted-foreground">Líquida {formatBRL(extra.extraNetCents)}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Aumento real sobre o salário</p>
              <p className="font-semibold">{realIncreasePercent(extra.extraGrossCents, extra.salaryCents).toFixed(2).replace(".", ",")}%</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Projetos recebidos</p>
              <p className="font-semibold">{extra.projects}</p>
              <p className="text-xs text-muted-foreground">Direcionado a metas {formatBRL(extra.directedCents)}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Meta de renda extra</p>
              {incomeGoal ? (
                <>
                  <p className="font-semibold">{achievementPercent(extra.extraGrossCents, targetCents)}%</p>
                  <p className="text-xs text-muted-foreground">de {formatBRL(targetCents)}</p>
                </>
              ) : (
                <Link href="/metas#renda-extra" className="text-primary hover:underline">Definir meta</Link>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-base">Maiores gastos {periodWord}</CardTitle>
          <Link href={`/analises?m=${competence}&p=${view}`} className="text-sm text-primary hover:underline">Ver análise</Link>
        </CardHeader>
        <CardContent>
          {topSpending.length === 0 ? (
            <p className="py-2 text-sm text-muted-foreground">Nenhum gasto variável neste período.</p>
          ) : (
            <RankBars items={topSpending} compact />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base">Tetos do 50/30/20</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          {usage.map((u) => {
            const pct = Math.min(100, u.usedPct);
            const over = u.usedCents > u.capCents;
            return (
              <div key={u.group} className="space-y-1">
                <div className="flex justify-between text-sm">
                  <span>{GROUP_LABEL[u.group]}</span>
                  <span className={over ? "font-medium text-destructive" : "text-muted-foreground"}>
                    {formatBRL(u.usedCents)} de {formatBRL(u.capCents)}
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: over ? "#dc2626" : GROUP_COLOR[u.group] }} />
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>

      {categoryUsage.length > 0 && (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">Tetos por categoria</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            {categoryUsage.map((c) => {
              const pct = Math.min(100, Math.round((c.usedCents / c.limitCents) * 100));
              const over = c.usedCents > c.limitCents;
              const near = !over && pct >= 80;
              return (
                <div key={c.id} className="space-y-1">
                  <div className="flex justify-between text-sm">
                    <span>{c.name}{c.strict && " · rígido"}</span>
                    <span className={over ? "font-medium text-destructive" : "text-muted-foreground"}>
                      {formatBRL(c.usedCents)} de {formatBRL(c.limitCents)}
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: over ? "#dc2626" : near ? "#f59e0b" : "#0f8a5f" }} />
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      {reserve && (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">Reserva de emergência</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            <div className="flex justify-between text-sm">
              <span>{formatBRL(reserve.currentAmountCents)} de {formatBRL(reserve.targetAmountCents)}</span>
              <span className="text-muted-foreground">{reservePct.toFixed(0)}%</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-primary" style={{ width: `${reservePct}%` }} />
            </div>
            <p className="text-xs text-muted-foreground">
              Aporte mensal sugerido: {formatBRL(reserve.monthlyContributionCents)}
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
