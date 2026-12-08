import { DebtsView, type DebtSummary } from "@/components/debts/debts-view";
import { prisma } from "@/lib/db";
import { currentCompetence } from "@/lib/competence";
import { debtProgress, installmentAmountFor } from "@/lib/engines/debt-engine";
import { requireUserId } from "@/server/auth";
import { ensureCompetence } from "@/server/competence";

export default async function DividasPage() {
  const userId = await requireUserId();
  const competence = currentCompetence();
  await ensureCompetence(userId, competence);

  const [debts, monthTxs] = await Promise.all([
    prisma.debt.findMany({ where: { userId }, orderBy: [{ status: "asc" }, { creditor: "asc" }] }),
    prisma.transaction.findMany({
      where: { userId, competence, debtId: { not: null } },
      select: { debtId: true, status: true, amountCents: true },
    }),
  ]);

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
    };
  });

  return <DebtsView debts={list} competence={competence} />;
}
