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
