import { addMonths } from "../competence";

export type GoalStatusValue = "ACTIVE" | "COMPLETED";

/** Meta atingida quando o saldo alcança ou supera o valor-alvo (UC11). */
export function goalStatusFor(currentCents: number, targetCents: number): GoalStatusValue {
  return targetCents > 0 && currentCents >= targetCents ? "COMPLETED" : "ACTIVE";
}

export interface GoalProgress {
  /** Percentual concluído, de 0 a 100 (arredondado). */
  pct: number;
  remainingCents: number;
  /** Meses até concluir no ritmo do aporte planejado; null quando não há aporte planejado. */
  monthsLeft: number | null;
  completed: boolean;
}

/** RF07: percentual concluído, valor restante e previsão de meses restantes. */
export function goalProgress(params: { targetCents: number; currentCents: number; monthlyCents: number }): GoalProgress {
  const { targetCents, currentCents, monthlyCents } = params;
  const remainingCents = Math.max(0, targetCents - currentCents);
  const pct = targetCents > 0 ? Math.min(100, Math.round((Math.max(0, currentCents) / targetCents) * 100)) : 0;
  const completed = goalStatusFor(currentCents, targetCents) === "COMPLETED";
  let monthsLeft: number | null;
  if (remainingCents === 0) monthsLeft = 0;
  else monthsLeft = monthlyCents > 0 ? Math.ceil(remainingCents / monthlyCents) : null;
  return { pct, remainingCents, monthsLeft, completed };
}

/** Competência estimada de conclusão a partir da competência de referência. */
export function estimatedCompletion(competence: string, monthsLeft: number | null): string | null {
  return monthsLeft === null ? null : addMonths(competence, monthsLeft);
}

/**
 * RN05: efeito de um lançamento vinculado a meta sobre o saldo. Só conta quando PAID.
 * Aporte tem valor positivo; resgate é gravado com valor negativo e reduz o saldo.
 */
export function goalBalanceDelta(tx: { status: "PENDING" | "PAID"; amountCents: number }): number {
  return tx.status === "PAID" ? tx.amountCents : 0;
}

/**
 * RN16: aportes líquidos em metas reais (sem fundos de provisão), já deduzidos os resgates,
 * considerando só lançamentos pagos.
 */
export function netSavingsCents(
  txs: { goalId?: string | null; status: "PENDING" | "PAID"; amountCents: number }[],
  sinkingGoalIds: ReadonlySet<string>,
): number {
  return txs
    .filter((t) => t.goalId && !sinkingGoalIds.has(t.goalId) && t.status === "PAID")
    .reduce((acc, t) => acc + t.amountCents, 0);
}
