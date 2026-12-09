import { PageHeader } from "@/components/page-header";
import { DebtsView, type DebtCardOption, type DebtCategoryOption, type DebtSummary } from "@/components/debts/debts-view";
import { prisma } from "@/lib/db";
import { currentCompetence } from "@/lib/competence";
import { debtProgress, installmentAmountFor } from "@/lib/engines/debt-engine";
import { availableLimit } from "@/lib/engines/card-engine";
import { requireUserId } from "@/server/auth";
import { ensureCompetence } from "@/server/competence";
import { getCategories } from "@/server/month";

export default async function DividasPage() {
  const userId = await requireUserId();
  const competence = currentCompetence();
  await ensureCompetence(userId, competence);

  const [debts, monthTxs, cardRows, unpaid] = await Promise.all([
    prisma.debt.findMany({ where: { userId }, include: { card: { select: { name: true } }, category: { select: { name: true } } }, orderBy: [{ status: "asc" }, { creditor: "asc" }] }),
    prisma.transaction.findMany({
      where: { userId, competence, debtId: { not: null } },
      select: { debtId: true, status: true, amountCents: true },
    }),
    prisma.creditCard.findMany({ where: { userId, active: true }, orderBy: { name: "asc" } }),
    prisma.transaction.groupBy({ by: ["cardId"], where: { userId, cardId: { not: null }, status: "PENDING" }, _sum: { amountCents: true } }),
  ]);

  const categories: DebtCategoryOption[] = (await getCategories(userId))
    .filter((c) => c.defaultBudgetGroup !== "TITHE")
    .map((c) => ({ id: c.id, name: c.name, group: c.defaultBudgetGroup as DebtCategoryOption["group"] }));

  const cards: DebtCardOption[] = cardRows.map((c) => ({
    id: c.id,
    name: c.name,
    closingDay: c.closingDay,
    dueDay: c.dueDay,
    availableCents: availableLimit({ limitCents: c.limitCents, unpaidCents: unpaid.find((u) => u.cardId === c.id)?._sum.amountCents ?? 0 }),
  }));

  const list: DebtSummary[] = debts.map((d) => {
    const p = debtProgress({
      totalAmountCents: d.totalAmountCents,
      totalInstallments: d.totalInstallments,
      paidInstallments: d.paidInstallments,
      installmentAmountCents: d.installmentAmountCents,
      startCompetence: d.startCompetence,
    });
    const thisMonth = monthTxs.find((t) => t.debtId === d.id);
    return {
      id: d.id,
      creditor: d.creditor,
      totalCents: d.totalAmountCents,
      installmentCents: d.installmentAmountCents,
      nextInstallmentCents: installmentAmountFor(d, Math.min(d.paidInstallments + 1, d.totalInstallments)),
      lastInstallmentCents: installmentAmountFor(d, d.totalInstallments),
      totalInstallments: d.totalInstallments,
      paidInstallments: p.paidInstallments,
      remainingInstallments: p.remainingInstallments,
      remainingCents: p.remainingCents,
      pct: p.pct,
      dueDay: d.dueDay,
      startCompetence: d.startCompetence,
      endCompetence: p.endCompetence,
      completed: d.status === "PAID",
      monthStatus: thisMonth ? thisMonth.status : null,
      monthAmountCents: thisMonth ? thisMonth.amountCents : 0,
      paymentMethod: d.paymentMethod,
      cardId: d.cardId,
      cardName: d.card?.name ?? null,
      categoryId: d.categoryId,
      categoryName: d.category?.name ?? null,
      downPaymentCents: d.downPaymentCents,
    };
  });

  return (
    <>
      <PageHeader title="Dívidas" />
      <div className="mx-auto max-w-5xl p-4 md:p-8">
        <DebtsView debts={list} competence={competence} cards={cards} categories={categories} />
      </div>
    </>
  );
}
