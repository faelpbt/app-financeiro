import { MonthNav } from "@/components/month-nav";
import { TransactionRow } from "@/components/transaction-row";
import { Card, CardContent } from "@/components/ui/card";
import { currentCompetence, isValidCompetence } from "@/lib/competence";
import { summarizeMonth } from "@/lib/engines/budget-engine";
import { formatBRL } from "@/lib/money";
import { requireUserId } from "@/server/auth";
import { ensureCompetence } from "@/server/competence";
import { getMonthTransactions } from "@/server/month";

export default async function TransacoesPage({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const { m } = await searchParams;
  const competence = m && isValidCompetence(m) ? m : currentCompetence();
  const userId = await requireUserId();

  await ensureCompetence(userId, competence);
  const txs = await getMonthTransactions(userId, competence);
  const s = summarizeMonth(txs);

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Extrato</h1>
        <MonthNav competence={competence} basePath="/transacoes" />
      </div>

      <div className="grid grid-cols-3 gap-3 text-center">
        <Card><CardContent className="p-3"><p className="text-xs text-muted-foreground">Receitas</p><p className="text-sm font-semibold text-primary">{formatBRL(s.receitaTotalCents)}</p></CardContent></Card>
        <Card><CardContent className="p-3"><p className="text-xs text-muted-foreground">Saídas</p><p className="text-sm font-semibold">{formatBRL(s.saidasCents + s.dizimoCents)}</p></CardContent></Card>
        <Card><CardContent className="p-3"><p className="text-xs text-muted-foreground">Saldo livre</p><p className="text-sm font-semibold">{formatBRL(s.saldoLivreCents)}</p></CardContent></Card>
      </div>

      <Card>
        <CardContent className="p-4">
          {txs.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              Nenhum lançamento neste mês. Toque no botão + para registrar.
            </p>
          ) : (
            <ul className="divide-y">
              {txs.map((tx) => (
                <TransactionRow key={tx.id} tx={tx} />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
