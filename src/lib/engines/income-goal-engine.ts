import { addMonths } from "../competence";

export type PeriodView = "MONTH" | "QUARTER" | "SEMESTER" | "YEAR";
export const PERIOD_LABEL: Record<PeriodView, string> = {
  MONTH: "Mensal",
  QUARTER: "Trimestral",
  SEMESTER: "Semestral",
  YEAR: "Anual",
};
const PERIOD_SIZE: Record<PeriodView, number> = { MONTH: 1, QUARTER: 3, SEMESTER: 6, YEAR: 12 };

/** Competências do período (mês, trimestre, semestre ou ano civil) que contém a competência dada. */
export function periodCompetences(view: PeriodView, competence: string): string[] {
  const size = PERIOD_SIZE[view];
  const [y, m] = competence.split("-").map(Number);
  const startMonth = Math.floor((m - 1) / size) * size + 1;
  const first = `${y}-${String(startMonth).padStart(2, "0")}`;
  return Array.from({ length: size }, (_, i) => addMonths(first, i));
}

export interface IncomeTargetInput {
  mode: "FIXED_AMOUNT" | "PERCENT_OF_SALARY";
  targetAmountCents: number | null;
  targetPercentage: number | null;
}

/** RN08: meta de renda extra do período a partir do salário base mensal (R$/mês × meses, ou % do salário × meses). */
export function resolveTargetCents(goal: IncomeTargetInput, baseSalaryCents: number, months: number): number {
  const monthly =
    goal.mode === "FIXED_AMOUNT"
      ? (goal.targetAmountCents ?? 0)
      : Math.round((baseSalaryCents * (goal.targetPercentage ?? 0)) / 100);
  return monthly * months;
}

/** % da meta atingido (sem teto: 120% = passou da meta). */
export function achievementPercent(extraCents: number, targetCents: number): number {
  if (targetCents <= 0) return 0;
  return Math.round((extraCents / targetCents) * 100);
}

/** % real de aumento de renda sobre o salário base do período (duas casas). */
export function realIncreasePercent(extraCents: number, salaryCents: number): number {
  if (salaryCents <= 0) return 0;
  return Math.round((extraCents / salaryCents) * 10000) / 100;
}

/** Valor líquido de uma renda: desconta o dízimo (10%) quando a receita incide. */
export function netOfTithe(amountCents: number, incideDizimo: boolean): number {
  return incideDizimo ? amountCents - Math.round(amountCents * 0.1) : amountCents;
}

export interface MixTx {
  id: string;
  competence: string;
  type: "INCOME" | "EXPENSE";
  incomeSource: "FIXED_SALARY" | "EXTRA_INCOME" | null;
  amountCents: number;
  status: "PENDING" | "PAID";
  incideDizimo: boolean;
  fundedByTransactionId: string | null;
}

export interface MixPoint {
  competence: string;
  salaryCents: number;
  extraCents: number;
}

/** Salário (previsto) e renda extra recebida de cada competência, para o gráfico Salário vs. Renda Extra. */
export function incomeMix(txs: MixTx[], comps: string[]): MixPoint[] {
  return comps.map((competence) => {
    const month = txs.filter((t) => t.type === "INCOME" && t.competence === competence);
    return {
      competence,
      salaryCents: month.filter((t) => t.incomeSource === "FIXED_SALARY").reduce((a, t) => a + t.amountCents, 0),
      extraCents: month
        .filter((t) => t.incomeSource === "EXTRA_INCOME" && t.status === "PAID")
        .reduce((a, t) => a + t.amountCents, 0),
    };
  });
}

export interface ExtraIncomeSummary {
  salaryCents: number;
  /** Quantos meses do período têm salário lançado (base da média mensal). */
  salaryMonths: number;
  extraGrossCents: number;
  extraNetCents: number;
  projects: number;
  directedCents: number;
}

/** Totais do período para o comparativo de renda extra (só renda extra já recebida conta). */
export function summarizeExtraIncome(txs: MixTx[], comps: string[]): ExtraIncomeSummary {
  const inPeriod = txs.filter((t) => comps.includes(t.competence));
  const salaryTxs = inPeriod.filter((t) => t.type === "INCOME" && t.incomeSource === "FIXED_SALARY");
  const received = inPeriod.filter((t) => t.type === "INCOME" && t.incomeSource === "EXTRA_INCOME" && t.status === "PAID");
  const receivedIds = new Set(received.map((t) => t.id));
  return {
    salaryCents: salaryTxs.reduce((a, t) => a + t.amountCents, 0),
    salaryMonths: new Set(salaryTxs.map((t) => t.competence)).size,
    extraGrossCents: received.reduce((a, t) => a + t.amountCents, 0),
    extraNetCents: received.reduce((a, t) => a + netOfTithe(t.amountCents, t.incideDizimo), 0),
    projects: received.length,
    directedCents: inPeriod
      .filter((t) => t.type === "EXPENSE" && t.fundedByTransactionId !== null && receivedIds.has(t.fundedByTransactionId))
      .reduce((a, t) => a + t.amountCents, 0),
  };
}
