/**
 * RN14 — Previsão de fechamento do mês e simulador "Vai faltar dinheiro?".
 * Saldo projetado = renda alocável − saídas pagas − saídas pendentes − projeção de gasto variável restante.
 * O dízimo (já fora da renda alocável) e os lançamentos pagos com o caixa extra não entram.
 */

export interface ForecastTx {
  type: "INCOME" | "EXPENSE";
  amountCents: number;
  status: "PENDING" | "PAID";
  budgetGroup: "TITHE" | "NEEDS" | "LIFESTYLE" | "GOALS";
  fundedByTransactionId: string | null;
}

export interface ForecastInput {
  /** Base 50/30/20 da competência (salário após o dízimo). */
  allocableCents: number;
  txs: ForecastTx[];
  /** Média mensal de gasto variável (RN06) dos meses anteriores. */
  variableMonthlyAvgCents: number;
  daysInMonth: number;
  /** Dias que ainda faltam no mês, contando hoje (0 para meses passados). */
  daysRemaining: number;
  marginCents: number;
}

export interface Forecast {
  allocableCents: number;
  paidCents: number;
  pendingCents: number;
  variableRemainingCents: number;
  projectedCents: number;
  marginCents: number;
  /** Quanto ainda dá para gastar sem cair abaixo da margem de segurança. */
  safeToSpendCents: number;
  dailySafeCents: number;
  daysRemaining: number;
}

export function forecastClosing(input: ForecastInput): Forecast {
  const regular = input.txs.filter(
    (t) => t.type === "EXPENSE" && t.budgetGroup !== "TITHE" && t.fundedByTransactionId === null,
  );
  const paidCents = regular.filter((t) => t.status === "PAID").reduce((a, t) => a + t.amountCents, 0);
  const pendingCents = regular.filter((t) => t.status === "PENDING").reduce((a, t) => a + t.amountCents, 0);
  const variableRemainingCents =
    input.daysInMonth > 0
      ? Math.round((input.variableMonthlyAvgCents * input.daysRemaining) / input.daysInMonth)
      : 0;
  const projectedCents = input.allocableCents - paidCents - pendingCents - variableRemainingCents;
  const safeToSpendCents = Math.max(0, projectedCents - input.marginCents);
  return {
    allocableCents: input.allocableCents,
    paidCents,
    pendingCents,
    variableRemainingCents,
    projectedCents,
    marginCents: input.marginCents,
    safeToSpendCents,
    dailySafeCents: input.daysRemaining > 0 ? Math.floor(safeToSpendCents / input.daysRemaining) : 0,
    daysRemaining: input.daysRemaining,
  };
}

export type SimulationLevel = "OK" | "BELOW_MARGIN" | "NEGATIVE";

export interface Simulation {
  projectedAfterCents: number;
  level: SimulationLevel;
  /** Quanto falta para voltar à margem de segurança (0 quando está dentro dela). */
  deficitCents: number;
  maxSafeCents: number;
}

/** Impacto de um gasto à vista sobre o saldo projetado de fechamento. */
export function simulateSpend(forecast: Forecast, spendCents: number): Simulation {
  const projectedAfterCents = forecast.projectedCents - spendCents;
  const level: SimulationLevel =
    projectedAfterCents < 0 ? "NEGATIVE" : projectedAfterCents < forecast.marginCents ? "BELOW_MARGIN" : "OK";
  return {
    projectedAfterCents,
    level,
    deficitCents: Math.max(0, forecast.marginCents - projectedAfterCents),
    maxSafeCents: forecast.safeToSpendCents,
  };
}

/** Dias do mês e dias restantes (contando hoje) da competência em relação a hoje (YYYY-MM-DD). */
export function monthProgress(competence: string, today: string): { daysInMonth: number; daysRemaining: number } {
  const [y, m] = competence.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const current = today.slice(0, 7);
  if (competence < current) return { daysInMonth, daysRemaining: 0 };
  if (competence > current) return { daysInMonth, daysRemaining: daysInMonth };
  return { daysInMonth, daysRemaining: daysInMonth - Number(today.slice(8, 10)) + 1 };
}

/** Média mensal considerando só os meses que têm gasto variável (meses vazios não puxam a média para baixo). */
export function variableMonthlyAverage(monthlyTotalsCents: number[]): number {
  const filled = monthlyTotalsCents.filter((v) => v > 0);
  if (filled.length === 0) return 0;
  return Math.round(filled.reduce((a, v) => a + v, 0) / filled.length);
}
