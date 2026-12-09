import Link from "next/link";
import { RankBars } from "@/components/analises/rank-bars";
import { IncomeMixChart } from "@/components/charts/income-mix-chart";
import { TrendChart } from "@/components/charts/trend-chart";
import { InstallmentPlannerSummary } from "@/components/forecast/installment-planner";
import { HomeHero } from "@/components/home/hero";
import { Donut } from "@/components/home/donut";
import { Ring } from "@/components/home/ring";
import { Sparkline } from "@/components/home/sparkline";
import { MonthNav } from "@/components/month-nav";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { prisma } from "@/lib/db";
import { addMonths, currentCompetence, isValidCompetence, todayBelem } from "@/lib/competence";
import {
  computeAllocation,
  extraCashAvailableCents,
  groupUsage,
  savingsRatePct,
  summarizeMonth,
} from "@/lib/engines/budget-engine";
import { leisureVersusCardLimit } from "@/lib/engines/card-engine";
import { forecastClosing, monthProgress, variableMonthlyAverage } from "@/lib/engines/forecast-engine";
import { netSavingsCents } from "@/lib/engines/goal-engine";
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
import { rankSpending, variableSpends } from "@/lib/engines/spending-engine";
import { formatBRL } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import { requireUserId } from "@/server/auth";
import { ensureCompetence } from "@/server/competence";
import { getCategories, getTransactionsForCompetences } from "@/server/month";
import { getPlannerInput } from "@/server/planner";

const VIEWS: PeriodView[] = ["MONTH", "QUARTER", "SEMESTER", "YEAR"];
const MONTH_SHORT = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const GROUP_LABEL = { NEEDS: "Necessidades", LIFESTYLE: "Estilo de vida", GOALS: "Objetivos" } as const;
const GROUP_COLOR = { NEEDS: "#2f6fde", LIFESTYLE: "#e88a17", GOALS: "#0f9f7e" } as const;
const PERIOD_CHIP = { MONTH: "Mês", QUARTER: "Trimestre", SEMESTER: "Semestre", YEAR: "Ano" } as const;

const chipDark = (active: boolean) =>
  cn("rounded-full px-3.5 py-1.5 text-sm font-bold transition-colors", active ? "bg-white text-brand" : "bg-white/10 text-white hover:bg-white/20");

/** Valor sem centavos, como nos cartões do protótipo. */
const k = (cents: number) => formatBRL(cents).replace(/,\d\d$/, "");

function Kpi({
  label,
  value,
  series,
  color,
  footer,
  tone,
}: {
  label: string;
  value: string;
  series?: number[];
  color: string;
  footer?: React.ReactNode;
  tone?: "bad";
}) {
  return (
    <Card>
      <CardContent className="space-y-1 p-4">
        <p className="text-xs font-semibold text-muted-foreground">{label}</p>
        <p className={cn("text-xl font-extrabold tracking-tight", tone === "bad" && "text-coral")}>{value}</p>
        {series && <Sparkline values={series} color={color} />}
        {footer && <div className="text-xs text-muted-foreground">{footer}</div>}
      </CardContent>
    </Card>
  );
}

function CardTitleRow({ title, href, link }: { title: string; href?: string; link?: string }) {
  return (
    <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
      <CardTitle>{title}</CardTitle>
      {href && link && (
        <Link href={href} className="text-sm font-bold text-mint hover:underline">
          {link}
        </Link>
      )}
    </CardHeader>
  );
}

export default async function HomePage({ searchParams }: { searchParams: Promise<{ m?: string; p?: string }> }) {
  const { m, p } = await searchParams;
  const view: PeriodView = VIEWS.includes(p as PeriodView) ? (p as PeriodView) : "MONTH";
  const competence = m && isValidCompetence(m) ? m : currentCompetence();
  const userId = await requireUserId();
  const isMonth = view === "MONTH";

  await ensureCompetence(userId, competence);
  const comps = periodCompetences(view, competence);
  const trendComps = [5, 4, 3, 2, 1, 0].map((n) => addMonths(competence, -n));
  const prevComps = trendComps.slice(2, 5);

  const supabase = await createClient();
  const [allTxs, sinkingGoals, incomeGoal, userSettings, categories, authRes, cardRows, pendingCard, topGoals, plannerInput] = await Promise.all([
    getTransactionsForCompetences(userId, [...new Set([...comps, ...trendComps])]),
    prisma.financialGoal.findMany({ where: { userId, isSinkingFundGoal: true }, select: { id: true } }),
    prisma.extraIncomeGoal.findFirst({ where: { userId, active: true }, orderBy: { createdAt: "asc" } }),
    prisma.userSettings.findUnique({ where: { userId }, select: { minSafetyMarginCents: true } }),
    getCategories(userId),
    supabase.auth.getUser(),
    prisma.creditCard.findMany({ where: { userId, active: true }, orderBy: { name: "asc" } }),
    prisma.transaction.findMany({
      where: { userId, status: "PENDING", cardId: { not: null } },
      select: { cardId: true, competence: true, amountCents: true },
    }),
    prisma.financialGoal.findMany({
      where: { userId, status: "ACTIVE", isSinkingFundGoal: false },
      orderBy: [{ isEmergencyFund: "desc" }, { title: "asc" }],
      take: 3,
    }),
    isMonth ? getPlannerInput(userId) : Promise.resolve(null),
  ]);

  const authUser = authRes.data.user;
  const rawName = (authUser?.user_metadata?.full_name as string | undefined) ?? (authUser?.user_metadata?.name as string | undefined) ?? authUser?.email?.split("@")[0] ?? "";
  const firstName = rawName.split(/[\s._-]+/)[0];
  const name = firstName ? firstName.charAt(0).toUpperCase() + firstName.slice(1) : "você";

  const sinkingIds = new Set(sinkingGoals.map((g) => g.id));
  const txs = allTxs.filter((t) => comps.includes(t.competence));
  const summary = summarizeMonth(txs);
  const allocation = computeAllocation(txs.filter((t) => t.type === "INCOME"));
  const usage = groupUsage(txs, allocation);
  const caixaExtra = extraCashAvailableCents(txs);
  const savedCents = netSavingsCents(txs, sinkingIds);
  const savingsRate = savingsRatePct(savedCents, summary.rendaLiquidaCents);
  const topSpending = rankSpending(variableSpends(txs), [], "item").items.slice(0, 5);
  const empty = txs.length === 0;

  // Séries dos últimos 6 meses para os mini-gráficos e o gráfico de tendência.
  const series = trendComps.map((c) => {
    const mt = allTxs.filter((t) => t.competence === c);
    const sm = summarizeMonth(mt);
    const saved = netSavingsCents(mt, sinkingIds);
    return {
      c,
      label: MONTH_SHORT[Number(c.slice(5, 7)) - 1],
      income: sm.receitaTotalCents,
      net: sm.rendaLiquidaCents,
      out: sm.saidasCents,
      free: sm.saldoLivreCents,
      extra: extraCashAvailableCents(mt),
      rate: savingsRatePct(saved, sm.rendaLiquidaCents),
      outflowWithTithe: sm.saidasCents + sm.dizimoCents,
    };
  });

  // Gráfico Receitas × saídas: por dia na visão mensal (dia 1 até hoje no mês corrente), por mês nas demais.
  const today = todayBelem();
  const monthDays = monthProgress(competence, today).daysInMonth;
  const lastDay = competence === today.slice(0, 7) ? Number(today.slice(8, 10)) : monthDays;
  const trendData = isMonth
    ? Array.from({ length: lastDay }, (_, i) => {
        const day = i + 1;
        const iso = `${competence}-${String(day).padStart(2, "0")}`;
        const sm = summarizeMonth(txs.filter((t) => t.dueDate.slice(0, 10) === iso));
        return { label: String(day), incomeCents: sm.receitaTotalCents, outflowCents: sm.saidasCents + sm.dizimoCents };
      })
    : comps.map((c) => {
        const sm = summarizeMonth(allTxs.filter((t) => t.competence === c));
        return { label: MONTH_SHORT[Number(c.slice(5, 7)) - 1], incomeCents: sm.receitaTotalCents, outflowCents: sm.saidasCents + sm.dizimoCents };
      });
  const trendHint = isMonth ? (lastDay === 1 ? "dia 1" : `dias 1 a ${lastDay}`) : `${comps.length} meses`;

  const forecast = isMonth
    ? forecastClosing({
        allocableCents: allocation.baseCents,
        txs,
        variableMonthlyAvgCents: variableMonthlyAverage(
          prevComps.map((c) => variableSpends(allTxs.filter((t) => t.competence === c)).reduce((a, t) => a + t.amountCents, 0)),
        ),
        marginCents: userSettings?.minSafetyMarginCents ?? 0,
        ...monthProgress(competence, todayBelem()),
      })
    : null;
  const daysInMonth = monthProgress(competence, todayBelem()).daysInMonth;

  const categoryUsage = categories
    .filter((c) => c.monthlyLimitCents !== null)
    .map((c) => ({
      id: c.id,
      name: c.name,
      strict: c.strictLimit,
      limitCents: (c.monthlyLimitCents as number) * comps.length,
      usedCents: txs.filter((t) => t.type === "EXPENSE" && t.categoryId === c.id).reduce((a, t) => a + t.amountCents, 0),
    }));

  // Renda extra e comparativo com o salário.
  const mix = incomeMix(txs, comps);
  const extra = summarizeExtraIncome(txs, comps);
  const avgSalary = extra.salaryMonths > 0 ? Math.round(extra.salaryCents / extra.salaryMonths) : 0;
  const goalInput = incomeGoal
    ? {
        mode: incomeGoal.targetMode,
        targetAmountCents: incomeGoal.targetAmountCents,
        targetPercentage: incomeGoal.targetPercentage === null ? null : Number(incomeGoal.targetPercentage),
      }
    : null;
  const targetCents = goalInput ? resolveTargetCents(goalInput, avgSalary, comps.length) : 0;
  const monthlyTarget = goalInput ? resolveTargetCents(goalInput, avgSalary, 1) : 0;
  const mixData = mix.map((x) => ({ ...x, label: MONTH_SHORT[Number(x.competence.slice(5, 7)) - 1] }));
  const directedPct = extra.extraNetCents > 0 ? Math.round((extra.directedCents / extra.extraNetCents) * 100) : 0;

  // Cartões: limite real (RN03) e fatura/parcelas futuras do mês selecionado.
  const cardSummaries = cardRows.map((c) => {
    const rows = pendingCard.filter((t) => t.cardId === c.id);
    const unpaid = rows.reduce((a, t) => a + t.amountCents, 0);
    const invoice = rows.filter((t) => t.competence === competence).reduce((a, t) => a + t.amountCents, 0);
    const future = rows.filter((t) => t.competence > competence).reduce((a, t) => a + t.amountCents, 0);
    return { id: c.id, name: c.name, limit: c.limitCents, unpaid, invoice, future, available: c.limitCents - unpaid };
  });
  const totalLimit = cardSummaries.reduce((a, c) => a + c.limit, 0);
  const totalAvailable = cardSummaries.reduce((a, c) => a + c.available, 0);
  const leisure = cardSummaries.length > 0 ? leisureVersusCardLimit({ lifestyleCapCents: allocation.lifestyleCapCents, availableCardLimitCents: totalAvailable }) : null;

  const qs = (next: PeriodView) => `/?p=${next}&m=${competence}`;

  return (
    <>
      <HomeHero name={name} forecast={forecast} daysInMonth={daysInMonth}>
        <MonthNav competence={competence} basePath={`/?p=${view}`} tone="dark" />
        <div className="flex flex-wrap gap-2">
          {VIEWS.map((v) => (
            <Link key={v} href={qs(v)} className={chipDark(view === v)} aria-label={PERIOD_LABEL[v]}>
              {PERIOD_CHIP[v]}
            </Link>
          ))}
        </div>
      </HomeHero>

      <div className="mx-auto max-w-5xl space-y-4 p-4 md:p-8">
        {empty && (
          <Card>
            <CardContent className="p-6 text-center text-sm text-muted-foreground">
              Nenhum lançamento neste período ainda. Use o botão + para registrar sua primeira receita ou despesa.
            </CardContent>
          </Card>
        )}

        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
          <Kpi label="Receita" value={k(summary.receitaTotalCents)} series={series.map((s) => s.income)} color="#0f9f7e" />
          <Kpi label="Renda líquida" value={k(summary.rendaLiquidaCents)} series={series.map((s) => s.net)} color="#2f6fde" />
          <Kpi label="Saídas" value={k(summary.saidasCents)} series={series.map((s) => s.out)} color="#e0483b" />
          <Kpi label="Saldo livre" value={k(summary.saldoLivreCents)} series={series.map((s) => s.free)} color="#0f9f7e" tone={summary.saldoLivreCents < 0 ? "bad" : undefined} />
          <Kpi
            label="Caixa extra"
            value={k(caixaExtra)}
            series={series.map((s) => s.extra)}
            color="#e88a17"
            footer={caixaExtra > 0 ? <Link href="/metas" className="font-bold text-mint hover:underline">Direcionar →</Link> : "Nada a direcionar"}
          />
          <Kpi
            label="Taxa de poupança"
            value={`${savingsRate.toFixed(1).replace(".", ",")}%`}
            series={series.map((s) => s.rate)}
            color="#0f9f7e"
            footer={`meta 20% · aportes ${k(savedCents)}`}
          />
          {cardSummaries.length > 0 && (
            <Card>
              <CardContent className="space-y-2 p-4">
                <p className="text-xs font-semibold text-muted-foreground">Limite livre cartão</p>
                <p className="text-xl font-extrabold tracking-tight">{k(totalAvailable)}</p>
                <div className="h-2 overflow-hidden rounded-full bg-muted">
                  <div className="bar-grow h-full rounded-full bg-mint" style={{ width: `${totalLimit > 0 ? Math.max(0, Math.min(100, (totalAvailable / totalLimit) * 100)) : 0}%` }} />
                </div>
              </CardContent>
            </Card>
          )}
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
              <CardTitle>Receitas × saídas</CardTitle>
              <span className="text-sm text-muted-foreground">{trendHint}</span>
            </CardHeader>
            <CardContent>
              <TrendChart data={trendData} labelPrefix={isMonth ? "Dia " : ""} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
              <CardTitle>Orçamento 50/30/20</CardTitle>
              <span className="text-sm text-muted-foreground">base {k(allocation.baseCents)}</span>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-col items-center gap-5 sm:flex-row">
                <Donut segments={usage.map((u) => ({ value: u.usedCents, color: GROUP_COLOR[u.group] }))} size={130}>
                  <div>
                    <p className="text-lg font-extrabold leading-tight">{k(usage.reduce((a, u) => a + u.usedCents, 0))}</p>
                    <p className="text-xs text-muted-foreground">gastos</p>
                  </div>
                </Donut>
                <div className="w-full space-y-3">
                  {usage.map((u) => {
                    const over = u.usedCents > u.capCents;
                    return (
                      <div key={u.group} className="space-y-1">
                        <div className="flex items-center justify-between text-sm">
                          <span className="inline-flex items-center gap-1.5 font-bold">
                            <span className="inline-block size-2.5 rounded-full" style={{ backgroundColor: GROUP_COLOR[u.group] }} />
                            {GROUP_LABEL[u.group]}
                          </span>
                          <span className={cn("font-extrabold", over && "text-coral")}>{Math.round(u.usedPct)}%</span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-muted">
                          <div className="bar-grow h-full rounded-full" style={{ width: `${Math.min(100, u.usedPct)}%`, backgroundColor: over ? "#e0483b" : GROUP_COLOR[u.group] }} />
                        </div>
                        <p className="text-xs text-muted-foreground">{formatBRL(u.usedCents)} de {formatBRL(u.capCents)}</p>
                      </div>
                    );
                  })}
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                <span className="mr-1 inline-block size-2 rounded-full bg-tithe" />Dízimo {k(summary.dizimoCents)}
              </p>
              {leisure && leisure.toGoalsCents > 0 && (
                <p className="rounded-xl bg-mint/10 p-3 text-sm font-semibold">
                  Lazer limitado ao cartão: {k(leisure.toGoalsCents)} vão para metas
                </p>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardTitleRow title="Maiores gastos variáveis" href={`/analises?m=${competence}&p=${view}`} link="Ranking" />
            <CardContent>
              {topSpending.length === 0 ? (
                <p className="py-2 text-sm text-muted-foreground">Nenhum gasto variável neste período.</p>
              ) : (
                <RankBars items={topSpending} compact />
              )}
            </CardContent>
          </Card>

          <Card>
            <CardTitleRow title="Salário × renda extra" href="/metas#renda-extra" link="Meta" />
            <CardContent className="space-y-3">
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <p className="text-xs text-muted-foreground">Aumento</p>
                  <p className="text-xl font-extrabold text-mint">+{realIncreasePercent(extra.extraGrossCents, extra.salaryCents).toFixed(0)}%</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Da meta</p>
                  <p className="text-xl font-extrabold">{goalInput ? `${achievementPercent(extra.extraGrossCents, targetCents)}%` : "—"}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Projetos</p>
                  <p className="text-xl font-extrabold">
                    {extra.projects}
                    {incomeGoal?.targetProjectsCount ? `/${incomeGoal.targetProjectsCount}` : ""}
                  </p>
                </div>
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-muted-foreground">Direcionado a metas</span>
                  <span className="font-bold">{formatBRL(extra.directedCents)} de {formatBRL(extra.extraNetCents)} líquidos ({directedPct}%)</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-muted">
                  <div className="bar-grow h-full rounded-full bg-mint" style={{ width: `${Math.min(100, directedPct)}%` }} />
                </div>
              </div>
              <IncomeMixChart data={mixData} metaCents={goalInput ? avgSalary + monthlyTarget : undefined} />
            </CardContent>
          </Card>
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          <Card>
            <CardTitleRow title="Metas" href="/metas" link="Todas" />
            <CardContent>
              {topGoals.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nenhuma meta ainda.</p>
              ) : (
                <div className="grid grid-cols-3 gap-2 text-center">
                  {topGoals.map((g) => (
                    <div key={g.id} className="flex flex-col items-center gap-1.5">
                      <Ring pct={g.targetAmountCents > 0 ? (g.currentAmountCents / g.targetAmountCents) * 100 : 0} />
                      <p className="text-xs font-bold leading-tight">{g.title}</p>
                      <p className="text-[11px] text-muted-foreground">{k(g.currentAmountCents)} / {k(g.targetAmountCents)}</p>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {plannerInput ? <InstallmentPlannerSummary input={plannerInput} /> : <div className="hidden lg:block" />}

          <Card>
            <CardTitleRow title="Limite do cartão" href="/cartoes" link="Faturas" />
            <CardContent className="space-y-4">
              {cardSummaries.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nenhum cartão ativo.</p>
              ) : (
                cardSummaries.map((c) => (
                  <div key={c.id} className="space-y-2">
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-bold">{c.name}</span>
                      <span className="font-extrabold text-mint">{k(c.available)} livres</span>
                    </div>
                    <div className="flex h-2.5 overflow-hidden rounded-full bg-muted">
                      <div className="bg-coral" style={{ width: `${(c.invoice / Math.max(1, c.limit)) * 100}%` }} />
                      <div className="bg-life" style={{ width: `${(c.future / Math.max(1, c.limit)) * 100}%` }} />
                      <div className="bg-mint" style={{ width: `${(Math.max(0, c.available) / Math.max(1, c.limit)) * 100}%` }} />
                    </div>
                    <div className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                      <span><span className="mr-1 inline-block size-2 rounded-full bg-coral" />Fatura {k(c.invoice)}</span>
                      <span><span className="mr-1 inline-block size-2 rounded-full bg-life" />Futuras {k(c.future)}</span>
                      <span><span className="mr-1 inline-block size-2 rounded-full bg-mint" />Livre</span>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>

        {categoryUsage.length > 0 && (
          <Card>
            <CardTitleRow title="Tetos por categoria" href="/configuracoes" link="Editar" />
            <CardContent className="space-y-4">
              {categoryUsage.map((c) => {
                const pct = Math.min(100, Math.round((c.usedCents / c.limitCents) * 100));
                const over = c.usedCents > c.limitCents;
                const near = !over && pct >= 80;
                return (
                  <div key={c.id} className="space-y-1">
                    <div className="flex justify-between text-sm">
                      <span className="font-bold">{c.name}{c.strict && " · rígido"}</span>
                      <span className={over ? "font-bold text-coral" : "text-muted-foreground"}>
                        {formatBRL(c.usedCents)} de {formatBRL(c.limitCents)}
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-muted">
                      <div className="bar-grow h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: over ? "#e0483b" : near ? "#e88a17" : "#0f9f7e" }} />
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        )}
      </div>
    </>
  );
}
