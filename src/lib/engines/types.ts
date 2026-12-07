/** Tipos de entrada dos engines: independentes do Prisma, para os engines serem código puro. */

export type TransactionType = "INCOME" | "EXPENSE";
export type BudgetGroup = "TITHE" | "NEEDS" | "LIFESTYLE" | "GOALS";
export type TransactionStatus = "PENDING" | "PAID";
export type IncomeSource = "FIXED_SALARY" | "EXTRA_INCOME";
export type RecurrenceFrequency = "MONTHLY" | "ANNUAL";

/** Subconjunto de uma transação que os engines precisam. Valores em centavos. */
export interface TxInput {
  id?: string;
  type: TransactionType;
  amountCents: number;
  budgetGroup: BudgetGroup;
  status: TransactionStatus;
  incomeSource?: IncomeSource | null;
  incideDizimo?: boolean;
  incideAlocacao?: boolean;
  goalId?: string | null;
  debtId?: string | null;
  fundedByTransactionId?: string | null;
}

export type PaymentMethod = "PIX" | "DEBIT" | "CREDIT_CARD" | "CASH";

/** Regra de recorrência (recurring_rules). */
export interface RuleInput {
  id: string;
  title: string;
  amountCents: number;
  type: TransactionType;
  budgetGroup: BudgetGroup;
  paymentMethod: PaymentMethod;
  categoryId?: string | null;
  dayOfMonth: number;
  frequency: RecurrenceFrequency;
  referenceMonth?: number | null;
  isSinkingFund?: boolean;
  /** Em receitas recorrentes: se o dízimo incide (padrão true). */
  incideDizimo?: boolean;
  active: boolean;
}

/** Lançamento a ser criado pelos engines (datas puras YYYY-MM-DD, RNF06). */
export interface TxDraft {
  title: string;
  amountCents: number;
  type: TransactionType;
  budgetGroup: BudgetGroup;
  paymentMethod: PaymentMethod;
  status: TransactionStatus;
  competence: string;
  dueDate: string;
  categoryId?: string | null;
  recurringRuleId?: string | null;
  incomeSource?: IncomeSource | null;
  incideDizimo: boolean;
  incideAlocacao: boolean;
}
