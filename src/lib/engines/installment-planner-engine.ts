import { addMonths } from "../competence";

/**
 * RN15 — Planejador "Quando e quanto posso parcelar?".
 * Dois critérios em cadeia: (1) reserva de emergência no piso de cobertura; (2) teto de comprometimento
 * e margem mínima respeitados em todas as competências do parcelamento.
 */

export const PLANNER_HORIZON_MONTHS = 24;
export const PLANNER_MAX_INSTALLMENTS = 24;
export const PLANNER_HEADLINE_INSTALLMENTS = 12;
export const PLANNER_GRID = [3, 6, 10, 12] as const;

export interface PlannerInput {
  /** Competência de hoje: o planejamento olha daqui para a frente. */
  currentCompetence: string;
  /** Renda alocável mensal pós-dízimo. */
  allocableCents: number;
  /** Contas fixas por mês (despesas anuais a 1/12). */
  fixedMonthlyCents: number;
  /** Média de gasto variável dos 3 meses anteriores (RN06). */
  variableAvgCents: number;
  marginCents: number;
  /** Teto de comprometimento (% da renda alocável) para parcelas. */
  maxCommitmentPct: number;
  /** Parcelas vigentes (cartão + dívidas) por competência. */
  existingParcelsCents: Record<string, number>;
  reserve: {
    present: boolean;
    currentCents: number;
    monthlyContributionCents: number;
    /** Piso: meses mínimos × custo essencial (RN19). */
    floorCents: number;
  };
  /** Maior limite real disponível entre os cartões ativos; null = sem cartão cadastrado. */
  cardAvailableCents: number | null;
}

export interface PlannerPurchase {
  totalCents: number;
  /** Quantidade desejada; sem ela, o planejador procura a menor viável. */
  installments?: number;
}

export type PlannerReason = "NO_RESERVE" | "RESERVE_BELOW_FLOOR" | "NO_CAPACITY" | "CARD_LIMIT" | "NO_VIABLE_PLAN";

export interface PlannerGridItem {
  n: number;
  maxInstallmentCents: number;
  maxTotalCents: number;
}

export interface PlannerResult {
  ok: boolean;
  reason: PlannerReason | null;
  /** (a) competência segura para iniciar. */
  startCompetence: string | null;
  /** Quando a reserva atinge o piso (null = não atinge no horizonte). */
  reserveReadyCompetence: string | null;
  reserveOkNow: boolean;
  /** (b) e (c) para a competência de início, em parcelamentos de `basisInstallments` vezes. */
  basisInstallments: number;
  maxInstallmentCents: number;
  maxTotalCents: number;
  /** (d) menor quantidade de parcelas viável e grade de opções. */
  recommendedInstallments: number | null;
  /** Valor da parcela da compra simulada. */
  installmentCents: number | null;
  grid: PlannerGridItem[];
}

function monthIndex(c: string): number {
  const [y, m] = c.split("-").map(Number);
  return y * 12 + (m - 1);
}

/** Quanto de parcela nova cabe na competência (menor entre teto de comprometimento e margem mínima). */
export function capacityAt(input: PlannerInput, competence: string): number {
  const existing = input.existingParcelsCents[competence] ?? 0;
  const ceiling = Math.floor((input.allocableCents * input.maxCommitmentPct) / 100) - existing;
  const margin =
    input.allocableCents - input.fixedMonthlyCents - existing - input.variableAvgCents - input.marginCents;
  return Math.max(0, Math.min(ceiling, margin));
}

/** Maior parcela que cabe em todas as competências de um parcelamento de n vezes iniciado em `start`. */
export function windowCapacity(input: PlannerInput, start: string, n: number): number {
  let min = Infinity;
  for (let i = 0; i < n; i++) min = Math.min(min, capacityAt(input, addMonths(start, i)));
  return min === Infinity ? 0 : min;
}

export function reserveReadyAt(input: PlannerInput, competence: string): boolean {
  if (!input.reserve.present) return false;
  const k = Math.max(0, monthIndex(competence) - monthIndex(input.currentCompetence));
  return input.reserve.currentCents + input.reserve.monthlyContributionCents * k >= input.reserve.floorCents;
}

function totalFor(input: PlannerInput, installmentCents: number, n: number): number {
  const total = installmentCents * n;
  return input.cardAvailableCents === null ? total : Math.min(total, Math.max(0, input.cardAvailableCents));
}

function empty(reason: PlannerReason, reserveReady: string | null, reserveOkNow: boolean): PlannerResult {
  return {
    ok: false,
    reason,
    startCompetence: null,
    reserveReadyCompetence: reserveReady,
    reserveOkNow,
    basisInstallments: PLANNER_HEADLINE_INSTALLMENTS,
    maxInstallmentCents: 0,
    maxTotalCents: 0,
    recommendedInstallments: null,
    installmentCents: null,
    grid: [],
  };
}

export function planInstallments(input: PlannerInput, purchase?: PlannerPurchase): PlannerResult {
  const starts = Array.from({ length: PLANNER_HORIZON_MONTHS }, (_, i) => addMonths(input.currentCompetence, i));
  const reserveReady = starts.find((c) => reserveReadyAt(input, c)) ?? null;
  const reserveOkNow = reserveReadyAt(input, input.currentCompetence);

  if (!input.reserve.present) return empty("NO_RESERVE", null, false);
  if (reserveReady === null) return empty("RESERVE_BELOW_FLOOR", null, reserveOkNow);

  let start: string | null = null;
  let chosenN: number | null = null;

  if (purchase) {
    if (input.cardAvailableCents !== null && purchase.totalCents > input.cardAvailableCents) {
      return empty("CARD_LIMIT", reserveReady, reserveOkNow);
    }
    for (const s of starts) {
      if (!reserveReadyAt(input, s)) continue;
      const candidates = purchase.installments
        ? [purchase.installments]
        : Array.from({ length: PLANNER_MAX_INSTALLMENTS }, (_, i) => i + 1);
      const n = candidates.find((k) => Math.ceil(purchase.totalCents / k) <= windowCapacity(input, s, k));
      if (n !== undefined) {
        start = s;
        chosenN = n;
        break;
      }
    }
    if (start === null) return empty("NO_VIABLE_PLAN", reserveReady, reserveOkNow);
  } else {
    start = starts.find((c) => reserveReadyAt(input, c) && capacityAt(input, c) > 0) ?? null;
    if (start === null) return empty("NO_CAPACITY", reserveReady, reserveOkNow);
  }

  const basis = chosenN ?? PLANNER_HEADLINE_INSTALLMENTS;
  const maxInstallmentCents = windowCapacity(input, start, basis);
  const grid = PLANNER_GRID.map((n) => {
    const maxInst = windowCapacity(input, start as string, n);
    return { n, maxInstallmentCents: maxInst, maxTotalCents: totalFor(input, maxInst, n) };
  });

  let recommended: number | null = chosenN;
  if (recommended === null && input.cardAvailableCents !== null && input.cardAvailableCents > 0) {
    // Diagnóstico: menor quantidade de parcelas que já permite usar todo o limite do cartão.
    for (let n = 1; n <= PLANNER_MAX_INSTALLMENTS; n++) {
      if (totalFor(input, windowCapacity(input, start, n), n) >= input.cardAvailableCents) {
        recommended = n;
        break;
      }
    }
  }

  return {
    ok: true,
    reason: null,
    startCompetence: start,
    reserveReadyCompetence: reserveReady,
    reserveOkNow,
    basisInstallments: basis,
    maxInstallmentCents,
    maxTotalCents: totalFor(input, maxInstallmentCents, basis),
    recommendedInstallments: recommended,
    installmentCents: purchase && chosenN ? Math.ceil(purchase.totalCents / chosenN) : null,
    grid,
  };
}
