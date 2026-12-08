import type { Prisma } from "@prisma/client";
import { currentCompetence, toDbDate } from "@/lib/competence";
import { debtStatusFor, installmentAmountFor, shouldProjectInstallment } from "@/lib/engines/debt-engine";
import { dueDateFor } from "@/lib/engines/projection-engine";

type Db = Prisma.TransactionClient;
type DebtRow = {
  id: string;
  creditor: string;
  totalAmountCents: number;
  installmentAmountCents: number;
  totalInstallments: number;
  paidInstallments: number;
  dueDay: number;
  startCompetence: string;
  status: "OPEN" | "PAID";
};

export function installmentTitle(creditor: string, n: number, total: number) {
  return `${creditor} (parcela ${n}/${total})`.slice(0, 80);
}

/** RN05: ajusta o contador de parcelas pagas e o status da dívida na mesma transação. */
export async function applyDebtDelta(db: Db, debtId: string, delta: number) {
  if (delta === 0) return;
  const debt = await db.debt.findUnique({ where: { id: debtId } });
  if (!debt) return;
  const paid = Math.min(debt.totalInstallments, Math.max(0, debt.paidInstallments + delta));
  await db.debt.update({
    where: { id: debtId },
    data: { paidInstallments: paid, status: debtStatusFor(paid, debt.totalInstallments) },
  });
}

async function projectOne(db: Db, userId: string, debt: DebtRow, competence: string) {
  const n = shouldProjectInstallment(debt, competence);
  if (n === null) return;
  const exists = await db.transaction.count({ where: { userId, debtId: debt.id, competence } });
  if (exists > 0) return;
  await db.transaction.create({
    data: {
      userId,
      debtId: debt.id,
      title: installmentTitle(debt.creditor, n, debt.totalInstallments),
      amountCents: installmentAmountFor(debt, n),
      type: "EXPENSE",
      budgetGroup: "NEEDS",
      paymentMethod: "PIX",
      status: "PENDING",
      competence,
      dueDate: toDbDate(dueDateFor(competence, debt.dueDay)),
      incideDizimo: false,
      incideAlocacao: false,
    },
  });
}

/** RF08: ao abrir a competência (vigente ou futura), projeta a parcela PENDING de cada dívida em aberto. */
export async function projectDebtInstallments(db: Db, userId: string, competence: string) {
  if (competence < currentCompetence()) return;
  const debts = await db.debt.findMany({ where: { userId, status: "OPEN" } });
  for (const d of debts) await projectOne(db, userId, d as DebtRow, competence);
}

/** Dívida recém-criada/editada: projeta nas competências já abertas (da vigente em diante). */
export async function materializeDebt(db: Db, userId: string, debtId: string) {
  const debt = await db.debt.findFirst({ where: { id: debtId, userId } });
  if (!debt) return;
  const cur = currentCompetence();
  const rows = await db.transaction.findMany({
    where: { userId, competence: { gte: cur } },
    distinct: ["competence"],
    select: { competence: true },
  });
  const competences = Array.from(new Set([cur, ...rows.map((r) => r.competence)])).sort();
  for (const c of competences) await projectOne(db, userId, debt as DebtRow, c);
}
