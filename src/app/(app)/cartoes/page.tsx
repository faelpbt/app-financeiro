import { CardsView, type CardSummary } from "@/components/cards/cards-view";
import { InstallmentPlanner } from "@/components/forecast/installment-planner";
import { PageHeader } from "@/components/page-header";
import { MonthNav } from "@/components/month-nav";
import { Card, CardContent } from "@/components/ui/card";
import { prisma } from "@/lib/db";
import { currentCompetence, isValidCompetence } from "@/lib/competence";
import { computeAllocation } from "@/lib/engines/budget-engine";
import { availableLimit, invoiceDueDate, leisureVersusCardLimit } from "@/lib/engines/card-engine";
import { formatBRL } from "@/lib/money";
import { requireUserId } from "@/server/auth";
import { ensureCompetence } from "@/server/competence";
import { getPlannerInput } from "@/server/planner";
import { getCategories, getMonthTransactions } from "@/server/month";

export default async function CartoesPage({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const { m } = await searchParams;
  const competence = m && isValidCompetence(m) ? m : currentCompetence();
  const userId = await requireUserId();

  await ensureCompetence(userId, competence);
  const [cardRows, monthTxs, categories, unpaid] = await Promise.all([
    prisma.creditCard.findMany({ where: { userId }, orderBy: [{ active: "desc" }, { name: "asc" }] }),
    getMonthTransactions(userId, competence),
    getCategories(userId),
    prisma.transaction.groupBy({
      by: ["cardId", "competence"],
      where: { userId, cardId: { not: null }, status: "PENDING" },
      _sum: { amountCents: true },
    }),
  ]);

  const plannerInput = await getPlannerInput(userId);

  const cards: CardSummary[] = cardRows.map((c) => {
    const rows = unpaid.filter((u) => u.cardId === c.id);
    const unpaidCents = rows.reduce((a, r) => a + (r._sum.amountCents ?? 0), 0);
    const futureCents = rows.filter((r) => r.competence > competence).reduce((a, r) => a + (r._sum.amountCents ?? 0), 0);
    const invoiceTxs = monthTxs.filter((t) => t.cardId === c.id);
    return {
      id: c.id,
      name: c.name,
      limitCents: c.limitCents,
      closingDay: c.closingDay,
      dueDay: c.dueDay,
      active: c.active,
      unpaidCents,
      availableCents: availableLimit({ limitCents: c.limitCents, unpaidCents }),
      futureCents,
      invoiceCents: invoiceTxs.reduce((a, t) => a + t.amountCents, 0),
      invoicePaid: invoiceTxs.length > 0 && invoiceTxs.every((t) => t.status === "PAID"),
      invoiceDueDate: invoiceDueDate(competence, c.closingDay, c.dueDay),
      invoiceTxs,
    };
  });

  // RN12: teto de Estilo de Vida (30%) x limite disponível dos cartões ativos.
  const allocation = computeAllocation(monthTxs.filter((t) => t.type === "INCOME"));
  const availableTotal = cards.filter((c) => c.active).reduce((a, c) => a + Math.max(0, c.availableCents), 0);
  const leisure = leisureVersusCardLimit({
    lifestyleCapCents: allocation.lifestyleCapCents,
    availableCardLimitCents: availableTotal,
  });

  return (
    <>
      <PageHeader title="Cartões" />
    <div className="mx-auto max-w-5xl space-y-4 p-4 md:p-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <MonthNav competence={competence} basePath="/cartoes" />
      </div>

      {cards.some((c) => c.active) && allocation.lifestyleCapCents > 0 && leisure.toGoalsCents > 0 && (
        <Card>
          <CardContent className="p-4 text-sm">
            O teto de Estilo de Vida ({formatBRL(allocation.lifestyleCapCents)}) é maior que o limite disponível nos cartões
            ({formatBRL(availableTotal)}). No cartão, o uso fica limitado a {formatBRL(leisure.cardUseCents)}; os{" "}
            <strong>{formatBRL(leisure.toGoalsCents)}</strong> de diferença devem ser direcionados às metas.
          </CardContent>
        </Card>
      )}

      <CardsView cards={cards} competence={competence} categories={categories} />

      <InstallmentPlanner input={plannerInput} />
    </div>
    </>
  );
}
