import { prisma } from "@/lib/db";
import { fromDbDate } from "@/lib/competence";

export interface MonthTx {
  id: string;
  competence: string;
  title: string;
  amountCents: number;
  type: "INCOME" | "EXPENSE";
  budgetGroup: "TITHE" | "NEEDS" | "LIFESTYLE" | "GOALS";
  paymentMethod: "PIX" | "DEBIT" | "CREDIT_CARD" | "CASH";
  status: "PENDING" | "PAID";
  incomeSource: "FIXED_SALARY" | "EXTRA_INCOME" | null;
  incideDizimo: boolean;
  incideAlocacao: boolean;
  isManualOverride: boolean;
  goalId: string | null;
  debtId: string | null;
  fundedByTransactionId: string | null;
  recurringRuleId: string | null;
  categoryId: string | null;
  categoryName: string | null;
  dueDate: string;
  cardId: string | null;
  cardName: string | null;
  installmentGroupId: string | null;
  installmentCurrent: number | null;
  installmentTotal: number | null;
  refundOfTransactionId: string | null;
}

export async function getMonthTransactions(userId: string, competence: string): Promise<MonthTx[]> {
  return getTransactionsForCompetences(userId, [competence]);
}

/** Lançamentos de várias competências de uma vez (visões trimestral, semestral e anual). */
export async function getTransactionsForCompetences(userId: string, competences: string[]): Promise<MonthTx[]> {
  const rows = await prisma.transaction.findMany({
    where: { userId, competence: { in: competences } },
    include: { category: { select: { name: true } }, card: { select: { name: true } } },
    orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }],
  });
  return rows.map((r) => ({
    id: r.id,
    competence: r.competence,
    title: r.title,
    amountCents: r.amountCents,
    type: r.type,
    budgetGroup: r.budgetGroup,
    paymentMethod: r.paymentMethod,
    status: r.status,
    incomeSource: r.incomeSource,
    incideDizimo: r.incideDizimo,
    incideAlocacao: r.incideAlocacao,
    isManualOverride: r.isManualOverride,
    goalId: r.goalId,
    debtId: r.debtId,
    fundedByTransactionId: r.fundedByTransactionId,
    recurringRuleId: r.recurringRuleId,
    categoryId: r.categoryId,
    categoryName: r.category?.name ?? null,
    dueDate: fromDbDate(r.dueDate),
    cardId: r.cardId,
    cardName: r.card?.name ?? null,
    installmentGroupId: r.installmentGroupId,
    installmentCurrent: r.installmentCurrent,
    installmentTotal: r.installmentTotal,
    refundOfTransactionId: r.refundOfTransactionId,
  }));
}

export async function getCategories(userId: string) {
  return prisma.category.findMany({
    where: { userId },
    orderBy: [{ defaultBudgetGroup: "asc" }, { name: "asc" }],
    select: { id: true, name: true, defaultBudgetGroup: true, monthlyLimitCents: true, strictLimit: true },
  });
}
