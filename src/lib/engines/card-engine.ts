import { addMonths } from "../competence";
import { splitInstallments } from "../money";
import { dueDateFor } from "./projection-engine";
import type { BudgetGroup } from "./types";

function lastDayOf(competence: string): number {
  const [y, m] = competence.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/**
 * RN04: compra feita depois do dia de fechamento entra na fatura (competência) do mês seguinte.
 * Fechamento em dia inexistente no mês (ex.: 31 em abril) vale o último dia do mês.
 */
export function invoiceCompetence(purchaseDate: string, closingDay: number): string {
  const competence = purchaseDate.slice(0, 7);
  const day = Number(purchaseDate.slice(8, 10));
  const effectiveClosing = Math.min(closingDay, lastDayOf(competence));
  return day > effectiveClosing ? addMonths(competence, 1) : competence;
}

/** Vencimento da fatura: se o dia de vencimento é depois do fechamento, vence no mesmo mês; senão, no seguinte. */
export function invoiceDueDate(competence: string, closingDay: number, dueDay: number): string {
  return dueDay > closingDay ? dueDateFor(competence, dueDay) : dueDateFor(addMonths(competence, 1), dueDay);
}

/** Mesma data n meses depois (dia limitado ao último dia do mês de destino). */
export function addMonthsToDate(isoDate: string, n: number): string {
  const target = addMonths(isoDate.slice(0, 7), n);
  return dueDateFor(target, Number(isoDate.slice(8, 10)));
}

export interface CardTxDraft {
  title: string;
  amountCents: number;
  budgetGroup: Exclude<BudgetGroup, "TITHE">;
  categoryId: string | null;
  cardId: string;
  competence: string;
  dueDate: string;
  installmentCurrent: number | null;
  installmentTotal: number | null;
  endCompetence: string | null;
}

/**
 * RN04 / UC07: gera a compra no cartão. À vista = 1 lançamento. Parcelada = n lançamentos em
 * competências consecutivas. Informando o valor da parcela (compra com juros), todas as parcelas
 * têm esse valor; informando o total, os centavos restantes vão para as primeiras parcelas.
 */
export function buildCardPurchase(params: {
  title: string;
  purchaseDate: string;
  closingDay: number;
  cardId: string;
  categoryId: string | null;
  budgetGroup: Exclude<BudgetGroup, "TITHE">;
  installments: number;
  totalCents?: number;
  installmentCents?: number;
}): CardTxDraft[] {
  const n = Math.max(1, Math.floor(params.installments));
  let amounts: number[];
  if (params.installmentCents !== undefined) {
    amounts = Array.from({ length: n }, () => params.installmentCents as number);
  } else {
    amounts = splitInstallments(params.totalCents ?? 0, n);
  }
  const first = invoiceCompetence(params.purchaseDate, params.closingDay);
  const end = addMonths(first, n - 1);

  return amounts.map((amountCents, i) => ({
    title: params.title,
    amountCents,
    budgetGroup: params.budgetGroup,
    categoryId: params.categoryId,
    cardId: params.cardId,
    competence: addMonths(first, i),
    dueDate: addMonthsToDate(params.purchaseDate, i),
    installmentCurrent: n > 1 ? i + 1 : null,
    installmentTotal: n > 1 ? n : null,
    endCompetence: n > 1 ? end : null,
  }));
}

/** RN03: limite real = limite total − tudo que está em aberto (fatura atual + parcelas futuras não pagas). */
export function availableLimit(params: { limitCents: number; unpaidCents: number }): number {
  return params.limitCents - params.unpaidCents;
}

export interface InstallmentProgress {
  total: number;
  paid: number;
  remaining: number;
  endCompetence: string | null;
}

/** RN11: parcelas pagas, restantes e mês de término de um parcelamento. */
export function installmentProgress(
  parcels: { status: "PENDING" | "PAID"; competence: string }[],
): InstallmentProgress {
  const total = parcels.length;
  const paid = parcels.filter((p) => p.status === "PAID").length;
  const end = parcels.reduce<string | null>((acc, p) => (acc === null || p.competence > acc ? p.competence : acc), null);
  return { total, paid, remaining: total - paid, endCompetence: end };
}

/**
 * RN12: se o teto de Estilo de Vida (30%) é maior que o limite disponível do cartão, o uso no
 * cartão fica limitado ao limite e a diferença é direcionada às metas.
 */
export function leisureVersusCardLimit(params: { lifestyleCapCents: number; availableCardLimitCents: number }) {
  const available = Math.max(0, params.availableCardLimitCents);
  const cardUseCents = Math.min(params.lifestyleCapCents, available);
  return { cardUseCents, toGoalsCents: Math.max(0, params.lifestyleCapCents - available) };
}
