import { PageHeader } from "@/components/page-header";
import { MonthNav } from "@/components/month-nav";
import { ExtratoList } from "@/components/extrato-list";
import { Card, CardContent } from "@/components/ui/card";
import { currentCompetence, isValidCompetence } from "@/lib/competence";
import { summarizeMonth } from "@/lib/engines/budget-engine";
import { formatBRL } from "@/lib/money";
import { requireUserId } from "@/server/auth";
import { ensureCompetence } from "@/server/competence";
import { getCategories, getMonthTransactions } from "@/server/month";

export default async function TransacoesPage({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const { m } = await searchParams;
  const competence = m && isValidCompetence(m) ? m : currentCompetence();
  const userId = await requireUserId();

  await ensureCompetence(userId, competence);
  const txs = await getMonthTransactions(userId, competence);
  const categories = await getCategories(userId);
  const s = summarizeMonth(txs);

  return (
    <>
      <PageHeader title="Transações" />
    <div className="mx-auto max-w-5xl space-y-4 p-4 md:p-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <MonthNav competence={competence} basePath="/transacoes" />
      </div>

      <div className="grid grid-cols-3 gap-3 text-left">
        <Card><CardContent className="p-3"><p className="text-xs font-semibold text-muted-foreground">Entradas</p><p className="text-base font-extrabold text-mint">{formatBRL(s.receitaTotalCents)}</p></CardContent></Card>
        <Card><CardContent className="p-3"><p className="text-xs font-semibold text-muted-foreground">Saídas</p><p className="text-base font-extrabold">{formatBRL(s.saidasCents + s.dizimoCents)}</p></CardContent></Card>
        <Card><CardContent className="p-3"><p className="text-xs font-semibold text-muted-foreground">Pendentes</p><p className="text-base font-extrabold">{txs.filter((t) => t.status === "PENDING").length}</p></CardContent></Card>
      </div>

      <Card>
        <CardContent className="p-4">
          <ExtratoList txs={txs} categories={categories} />
        </CardContent>
      </Card>
    </div>
    </>
  );
}
