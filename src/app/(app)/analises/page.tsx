import { Donut } from "@/components/home/donut";
import Link from "next/link";
import { RankBars, fmtPct } from "@/components/analises/rank-bars";
import { PageHeader } from "@/components/page-header";
import { MonthNav } from "@/components/month-nav";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { addMonths, competenceLabel, currentCompetence, isValidCompetence } from "@/lib/competence";
import { PERIOD_LABEL, periodCompetences, type PeriodView } from "@/lib/engines/income-goal-engine";
import { rankSpending, variableSpends, type RankBy } from "@/lib/engines/spending-engine";
import { formatBRL } from "@/lib/money";
import { cn } from "@/lib/utils";
import { requireUserId } from "@/server/auth";
import { ensureCompetence } from "@/server/competence";
import { getTransactionsForCompetences } from "@/server/month";

const DONUT_COLORS = ["#e0483b", "#e88a17", "#2f6fde", "#8a63c7", "#0f9f7e"];
const VIEWS: PeriodView[] = ["MONTH", "QUARTER", "SEMESTER", "YEAR"];
const chip = (active: boolean) =>
  cn("rounded-full border px-3 py-1.5 text-sm transition-colors", active ? "border-brand bg-brand font-semibold text-white" : "bg-background hover:bg-accent");

function cap(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export default async function AnalisesPage({
  searchParams,
}: {
  searchParams: Promise<{ m?: string; p?: string; v?: string; k?: string }>;
}) {
  const sp = await searchParams;
  const competence = sp.m && isValidCompetence(sp.m) ? sp.m : currentCompetence();
  const view: PeriodView = VIEWS.includes(sp.p as PeriodView) ? (sp.p as PeriodView) : "MONTH";
  const by: RankBy = sp.v === "category" ? "category" : "item";
  const userId = await requireUserId();

  await ensureCompetence(userId, competence);
  const comps = periodCompetences(view, competence);
  const prevComps = periodCompetences(view, addMonths(comps[0], -comps.length));
  const [curTxs, prevTxs] = await Promise.all([
    getTransactionsForCompetences(userId, comps),
    getTransactionsForCompetences(userId, prevComps),
  ]);

  const cur = variableSpends(curTxs);
  const prev = variableSpends(prevTxs);
  const ranking = rankSpending(cur, prev, by);
  const prevTotal = prev.reduce((a, t) => a + t.amountCents, 0);
  const totalVariation = prevTotal > 0 ? Math.round(((ranking.totalCents - prevTotal) / prevTotal) * 1000) / 10 : null;

  const periodLabel =
    comps.length === 1
      ? cap(competenceLabel(comps[0]))
      : `${cap(competenceLabel(comps[0]))} a ${cap(competenceLabel(comps[comps.length - 1]))}`;
  const prevLabel = comps.length === 1 ? "mês anterior" : "período anterior";

  const qs = (over: { p?: PeriodView; v?: RankBy; k?: string | null }) => {
    const params = new URLSearchParams({ m: competence, p: over.p ?? view, v: over.v ?? by });
    if (over.k) params.set("k", over.k);
    return `/analises?${params.toString()}`;
  };

  const active = sp.k ? ranking.items.find((i) => i.key === sp.k) : undefined;
  const activeTxs = active
    ? cur.filter((t) => active.txIds.includes(t.id)).sort((a, b) => (a.dueDate < b.dueDate ? 1 : -1))
    : [];
  const showYear = comps.length > 1;

  return (
    <>
      <PageHeader title="Análises" />
    <div className="mx-auto max-w-5xl space-y-4 p-4 md:p-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <MonthNav competence={competence} basePath={`/analises?p=${view}&v=${by}`} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          {VIEWS.map((p) => (
            <Link key={p} href={qs({ p })} className={chip(view === p)}>{PERIOD_LABEL[p]}</Link>
          ))}
        </div>
        <div className="flex gap-2">
          <Link href={qs({ v: "item" })} className={chip(by === "item")}>Por item</Link>
          <Link href={qs({ v: "category" })} className={chip(by === "category")}>Por categoria</Link>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[2fr_3fr]">
        <Card className="self-start">
          <CardContent className="space-y-4 p-5">
            <div className="flex flex-col items-center gap-5 sm:flex-row">
              <Donut
                size={140}
                segments={[
                  ...ranking.items.slice(0, 5).map((i, n) => ({ value: i.totalCents, color: DONUT_COLORS[n] })),
                  { value: ranking.items.slice(5).reduce((a, i) => a + i.totalCents, 0), color: "#8a9b96" },
                ]}
              >
                <div>
                  <p className="text-lg font-extrabold leading-tight">{formatBRL(ranking.totalCents).replace(/,\d\d$/, "")}</p>
                  <p className="text-xs text-muted-foreground">variáveis</p>
                </div>
              </Donut>
              <ul className="w-full space-y-1.5 text-sm">
                {ranking.items.slice(0, 5).map((i, n) => (
                  <li key={i.key} className="flex items-center justify-between gap-2">
                    <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold">
                      <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: DONUT_COLORS[n] }} />
                      <span className="truncate">{i.label}</span>
                    </span>
                    <span className="font-extrabold">{Math.round(i.sharePct)}%</span>
                  </li>
                ))}
                {ranking.items.length > 5 && (
                  <li className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-muted-foreground"><span className="size-2.5 rounded-full bg-[#dfe6e3]" />Outros</span>
                    <span className="font-extrabold">{Math.round(ranking.items.slice(5).reduce((a, i) => a + i.sharePct, 0))}%</span>
                  </li>
                )}
              </ul>
            </div>
            <div className="space-y-1 border-t pt-3">
              <p className="text-xs text-muted-foreground">{periodLabel}</p>
              <p className="text-xs text-muted-foreground">
                {ranking.count} {ranking.count === 1 ? "lançamento" : "lançamentos"} ·{" "}
                {totalVariation === null
                  ? `sem gastos no ${prevLabel} para comparar`
                  : `${totalVariation > 0 ? "+" : totalVariation < 0 ? "−" : ""}${fmtPct(Math.abs(totalVariation))} sobre o ${prevLabel} (${formatBRL(prevTotal)})`}
              </p>
              <p className="text-xs text-muted-foreground">
                Só gastos variáveis à vista. Fora: contas recorrentes, parcelas de dívidas, compras parceladas, aportes e dízimo.
              </p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle>Ranking de ofensores</CardTitle>
          </CardHeader>
          <CardContent>
            {ranking.items.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                Nenhum gasto variável neste período. Despesas avulsas (Pix, débito, dinheiro e cartão à vista) aparecem aqui.
              </p>
            ) : (
              <RankBars items={ranking.items} hrefFor={(i) => qs({ k: i.key })} activeKey={active?.key} />
            )}
          </CardContent>
        </Card>
      </div>

      {active && (
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-base">{active.label}: lançamentos</CardTitle>
            <Link href={qs({})} className="text-sm text-muted-foreground hover:text-foreground">Fechar</Link>
          </CardHeader>
          <CardContent>
            <ul className="divide-y">
              {activeTxs.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <span className="min-w-0 truncate">
                    <span className="mr-2 text-muted-foreground">
                      {t.dueDate.slice(8, 10)}/{t.dueDate.slice(5, 7)}
                      {showYear ? `/${t.dueDate.slice(2, 4)}` : ""}
                    </span>
                    {t.title}
                    {by === "item" && t.categoryName ? <span className="ml-2 text-xs text-muted-foreground">{t.categoryName}</span> : null}
                  </span>
                  <span className="shrink-0 font-medium">{formatBRL(t.amountCents)}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
    </>
  );
}
