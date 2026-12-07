import type { BudgetGroup, RecurrenceFrequency, TxInput } from "./types";

/** Percentuais fixos da regra (RN01, RN02, RN19). */
export const TITHE_PCT = 10;
export const NEEDS_PCT = 50;
export const LIFESTYLE_PCT = 30;
export const GOALS_PCT = 20;
export const SAVINGS_RATE_TARGET_PCT = 20;
export const EMERGENCY_RESERVE_PLAN_MONTHS = 12;

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

/** Percentual de um valor em centavos, arredondado ao centavo mais próximo. */
export function pctOf(cents: number, pct: number): number {
  return Math.round((cents * pct) / 100);
}

// ---------------------------------------------------------------------------
// RN01 — Dízimo pré-divisão
// ---------------------------------------------------------------------------

/** Dízimo da competência: 10% da soma das receitas com incideDizimo = true. */
export function computeTitheCents(incomes: Pick<TxInput, "amountCents" | "incideDizimo">[]): number {
  const base = sum(incomes.filter((i) => i.incideDizimo).map((i) => i.amountCents));
  return pctOf(base, TITHE_PCT);
}

// ---------------------------------------------------------------------------
// RN02 — Base líquida 50/30/20
// ---------------------------------------------------------------------------

export interface Allocation {
  /** Receitas com incideAlocacao = true (bruto). */
  grossCents: number;
  /** Dízimo incidente sobre essas receitas. */
  titheCents: number;
  /** Renda alocável pós-dízimo: base do 50/30/20. */
  baseCents: number;
  needsCapCents: number;
  lifestyleCapCents: number;
  goalsCapCents: number;
}

/**
 * Renda alocável = receitas que incidem na alocação menos o dízimo delas.
 * Os tetos 50/30/20 são calculados sobre ela; o 20% recebe a sobra de arredondamento
 * para que a soma dos três tetos seja sempre igual à base.
 */
export function computeAllocation(
  incomes: Pick<TxInput, "amountCents" | "incideDizimo" | "incideAlocacao">[],
): Allocation {
  const allocable = incomes.filter((i) => i.incideAlocacao);
  const grossCents = sum(allocable.map((i) => i.amountCents));
  const titheCents = computeTitheCents(allocable);
  const baseCents = grossCents - titheCents;
  const needsCapCents = pctOf(baseCents, NEEDS_PCT);
  const lifestyleCapCents = pctOf(baseCents, LIFESTYLE_PCT);
  const goalsCapCents = baseCents - needsCapCents - lifestyleCapCents;
  return { grossCents, titheCents, baseCents, needsCapCents, lifestyleCapCents, goalsCapCents };
}

/**
 * Caixa extra líquido recebido: receitas com incideAlocacao = false e status PAID,
 * deduzido o dízimo de cada uma (RN02).
 */
export function extraCashNetCents(incomes: TxInput[]): number {
  const received = incomes.filter(
    (i) => i.type === "INCOME" && !i.incideAlocacao && i.status === "PAID",
  );
  return sum(received.map((i) => i.amountCents)) - computeTitheCents(received);
}

/**
 * Caixa extra ainda não direcionado: caixa extra líquido menos os aportes em metas
 * financiados por essas receitas (fundedByTransactionId preenchido).
 */
export function extraCashAvailableCents(txs: TxInput[]): number {
  const funded = sum(
    txs
      .filter((t) => t.type === "EXPENSE" && t.goalId && t.fundedByTransactionId)
      .map((t) => t.amountCents),
  );
  return Math.max(0, extraCashNetCents(txs) - funded);
}

// ---------------------------------------------------------------------------
// Resumo da competência (indicadores do dashboard)
// ---------------------------------------------------------------------------

export interface MonthSummary {
  /** Todas as receitas (INCOME). */
  receitaTotalCents: number;
  salarioCents: number;
  rendaExtraCents: number;
  /** Dízimo previsto (lançamentos TITHE). */
  dizimoCents: number;
  /** Renda líquida = receita total − dízimo. */
  rendaLiquidaCents: number;
  /** Saídas (sem o dízimo, que já é abatido da renda líquida). */
  saidasCents: number;
  saidasPagasCents: number;
  saidasPendentesCents: number;
  /** Saldo livre = renda líquida − saídas. */
  saldoLivreCents: number;
}

export function summarizeMonth(txs: TxInput[]): MonthSummary {
  const incomes = txs.filter((t) => t.type === "INCOME");
  const expenses = txs.filter((t) => t.type === "EXPENSE");
  const tithe = expenses.filter((t) => t.budgetGroup === "TITHE");
  const outflows = expenses.filter((t) => t.budgetGroup !== "TITHE");

  const receitaTotalCents = sum(incomes.map((t) => t.amountCents));
  const dizimoCents = sum(tithe.map((t) => t.amountCents));
  const saidasPagasCents = sum(outflows.filter((t) => t.status === "PAID").map((t) => t.amountCents));
  const saidasPendentesCents = sum(
    outflows.filter((t) => t.status === "PENDING").map((t) => t.amountCents),
  );
  const rendaLiquidaCents = receitaTotalCents - dizimoCents;
  const saidasCents = saidasPagasCents + saidasPendentesCents;

  return {
    receitaTotalCents,
    salarioCents: sum(incomes.filter((t) => t.incomeSource !== "EXTRA_INCOME").map((t) => t.amountCents)),
    rendaExtraCents: sum(incomes.filter((t) => t.incomeSource === "EXTRA_INCOME").map((t) => t.amountCents)),
    dizimoCents,
    rendaLiquidaCents,
    saidasCents,
    saidasPagasCents,
    saidasPendentesCents,
    saldoLivreCents: rendaLiquidaCents - saidasCents,
  };
}

export interface GroupUsage {
  group: Exclude<BudgetGroup, "TITHE">;
  capCents: number;
  usedCents: number;
  /** Percentual do teto já consumido (pode passar de 100). */
  usedPct: number;
}

/** Consumo de cada grupo frente ao seu teto (previsto = pago + pendente). */
export function groupUsage(txs: TxInput[], allocation: Allocation): GroupUsage[] {
  const used = (g: BudgetGroup) =>
    sum(txs.filter((t) => t.type === "EXPENSE" && t.budgetGroup === g).map((t) => t.amountCents));
  const row = (group: GroupUsage["group"], capCents: number): GroupUsage => {
    const usedCents = used(group);
    return { group, capCents, usedCents, usedPct: capCents > 0 ? (usedCents / capCents) * 100 : 0 };
  };
  return [
    row("NEEDS", allocation.needsCapCents),
    row("LIFESTYLE", allocation.lifestyleCapCents),
    row("GOALS", allocation.goalsCapCents),
  ];
}

// ---------------------------------------------------------------------------
// RN16 — Taxa de poupança real
// ---------------------------------------------------------------------------

/**
 * Taxa de poupança real (%): aportes líquidos em metas reais (sem fundos de provisão,
 * já deduzidos os resgates) sobre a renda líquida pós-dízimo. Duas casas decimais.
 */
export function savingsRatePct(netSavingsCents: number, netIncomeCents: number): number {
  if (netIncomeCents <= 0) return 0;
  return Math.round((netSavingsCents / netIncomeCents) * 10000) / 100;
}

// ---------------------------------------------------------------------------
// RN19 — Custo essencial e reserva de emergência
// ---------------------------------------------------------------------------

export interface EssentialCostInput {
  /** Gasto NEEDS (sem parcelas de dívidas) por competência anterior, da mais recente para a mais antiga. */
  previousNeedsCents: number[];
  /** Recorrências ativas do grupo NEEDS. */
  activeNeedsRules: { amountCents: number; frequency: RecurrenceFrequency }[];
  /** Renda alocável pós-dízimo. */
  allocableBaseCents: number;
}

export type EssentialCostSource = "HISTORY_3M" | "HISTORY_PARTIAL" | "RECURRING_RULES" | "NEEDS_CAP";

export interface EssentialCost {
  cents: number;
  source: EssentialCostSource;
}

/**
 * Cascata de prioridade da RN19:
 * (1) média das 3 competências anteriores; (2) média das competências disponíveis;
 * (3) soma das recorrências NEEDS ativas (anuais a 1/12); (4) 50% da renda alocável.
 */
export function calculateEssentialCost(input: EssentialCostInput): EssentialCost {
  const history = input.previousNeedsCents.slice(0, 3);
  if (history.length >= 3) {
    return { cents: Math.round(sum(history) / 3), source: "HISTORY_3M" };
  }
  if (history.length > 0) {
    return { cents: Math.round(sum(history) / history.length), source: "HISTORY_PARTIAL" };
  }
  if (input.activeNeedsRules.length > 0) {
    const monthly = sum(
      input.activeNeedsRules.map((r) =>
        r.frequency === "ANNUAL" ? Math.round(r.amountCents / 12) : r.amountCents,
      ),
    );
    return { cents: monthly, source: "RECURRING_RULES" };
  }
  return { cents: pctOf(input.allocableBaseCents, NEEDS_PCT), source: "NEEDS_CAP" };
}

export interface EmergencyReserve {
  targetCents: number;
  /** Aporte mensal que completa a reserva em 12 meses, limitado ao teto de 20% (Objetivos). */
  suggestedMonthlyCents: number;
}

export function calculateEmergencyReserve(params: {
  essentialCostCents: number;
  minEmergencyMonths: number;
  currentCents: number;
  allocableBaseCents: number;
}): EmergencyReserve {
  const targetCents = params.minEmergencyMonths * params.essentialCostCents;
  const missing = Math.max(0, targetCents - params.currentCents);
  const planned = Math.round(missing / EMERGENCY_RESERVE_PLAN_MONTHS);
  const cap = pctOf(params.allocableBaseCents, GOALS_PCT);
  return { targetCents, suggestedMonthlyCents: Math.min(planned, cap) };
}

// ---------------------------------------------------------------------------
// RN09 — Teto individual por categoria
// ---------------------------------------------------------------------------

export interface CeilingCheck {
  /** Sobra do teto depois do novo gasto; null quando a categoria não tem teto. */
  remainingCents: number | null;
  exceeds: boolean;
}

export function checkCategoryCeiling(params: {
  limitCents: number | null;
  spentCents: number;
  newCents: number;
}): CeilingCheck {
  if (params.limitCents === null) return { remainingCents: null, exceeds: false };
  const remainingCents = params.limitCents - params.spentCents - params.newCents;
  return { remainingCents, exceeds: remainingCents < 0 };
}
