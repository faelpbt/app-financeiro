import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { currentCompetence, toDbDate } from "@/lib/competence";
import { cardDebtDrafts, debtStatusFor, installmentAmountFor, shouldProjectInstallment } from "@/lib/engines/debt-engine";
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
  paymentMethod: "BOLETO" | "PIX" | "CREDIT_CARD";
  cardId: string | null;
  categoryId: string | null;
};

/** Grupo 50/30/20 das parcelas: o da categoria da dívida (dízimo não vale aqui) ou Necessidades. */
export async function debtBudgetGroup(db: Db, userId: string, categoryId: string | null): Promise<"NEEDS" | "LIFESTYLE" | "GOALS"> {
  if (!categoryId) return "NEEDS";
  const c = await db.category.findFirst({ where: { id: categoryId, userId }, select: { defaultBudgetGroup: true } });
  return c && c.defaultBudgetGroup !== "TITHE" ? c.defaultBudgetGroup : "NEEDS";
}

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
  // Dívida no cartão já tem todas as parcelas lançadas na criação (ver materializeCardDebt).
  if (debt.paymentMethod === "CREDIT_CARD") return;
  const n = shouldProjectInstallment(debt, competence);
  if (n === null) return;
  const exists = await db.transaction.count({ where: { userId, debtId: debt.id, competence } });
  if (exists > 0) return;
  await db.transaction.create({
    data: {
      userId,
      debtId: debt.id,
      categoryId: debt.categoryId,
      title: installmentTitle(debt.creditor, n, debt.totalInstallments),
      amountCents: installmentAmountFor(debt, n),
      type: "EXPENSE",
      budgetGroup: await debtBudgetGroup(db, userId, debt.categoryId),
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
  if (debt.paymentMethod === "CREDIT_CARD") return materializeCardDebt(db, userId, debt as DebtRow);
  const cur = currentCompetence();
  const rows = await db.transaction.findMany({
    where: { userId, competence: { gte: cur } },
    distinct: ["competence"],
    select: { competence: true },
  });
  const competences = Array.from(new Set([cur, ...rows.map((r) => r.competence)])).sort();
  for (const c of competences) await projectOne(db, userId, debt as DebtRow, c);
}

/** Lança todas as parcelas pendentes da dívida na fatura do cartão (consome o limite de uma vez). */
async function materializeCardDebt(db: Db, userId: string, debt: DebtRow) {
  if (!debt.cardId || debt.status !== "OPEN") return;
  const card = await db.creditCard.findFirst({ where: { id: debt.cardId, userId } });
  if (!card) return;
  const drafts = cardDebtDrafts(debt, card);
  if (drafts.length === 0) return;
  const groupId = randomUUID();
  const budgetGroup = await debtBudgetGroup(db, userId, debt.categoryId);
  await db.transaction.createMany({
    data: drafts.map((x) => ({
      userId,
      debtId: debt.id,
      cardId: card.id,
      categoryId: debt.categoryId,
      title: installmentTitle(debt.creditor, x.n, debt.totalInstallments),
      amountCents: x.amountCents,
      type: "EXPENSE" as const,
      budgetGroup,
      paymentMethod: "CREDIT_CARD" as const,
      status: "PENDING" as const,
      competence: x.competence,
      dueDate: toDbDate(x.dueDate),
      incideDizimo: false,
      incideAlocacao: false,
      installmentGroupId: groupId,
      installmentCurrent: x.n,
      installmentTotal: debt.totalInstallments,
    })),
  });
}
