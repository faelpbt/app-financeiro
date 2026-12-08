import Link from "next/link";
import { RankBars, fmtPct } from "@/components/analises/rank-bars";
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

const VIEWS: PeriodView[] = ["MONTH", "QUARTER", "SEMESTER", "YEAR"];
const chip = (active: boolean) =>
  cn("rounded-full border px-3 py-1.5 text-sm transition-colors", active ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-accent");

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
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Análise de gastos</h1>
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

      <Card>
        <CardContent className="space-y-1 p-4">
          <p className="text-xs text-muted-foreground">{periodLabel}</p>
          <p className="text-lg font-semibold">{formatBRL(ranking.totalCents)} em gastos variáveis</p>
          <p className="text-xs text-muted-foreground">
            {ranking.count} {ranking.count === 1 ? "lançamento" : "lançamentos"} ·{" "}
            {totalVariation === null
              ? `sem gastos no ${prevLabel} para comparar`
              : `${totalVariation > 0 ? "+" : totalVariation < 0 ? "−" : ""}${fmtPct(Math.abs(totalVariation))} sobre o ${prevLabel} (${formatBRL(prevTotal)})`}
          </p>
          <p className="pt-1 text-xs text-muted-foreground">
            Não entram contas fixas, parcelas de dívidas e do cartão, aportes em metas nem o dízimo.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">{by === "item" ? "Maiores gastos por item" : "Maiores gastos por categoria"}</CardTitle>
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
  );
}
