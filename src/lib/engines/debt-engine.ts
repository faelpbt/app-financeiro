import { addMonths } from "../competence";

function monthIndex(competence: string): number {
  const [y, m] = competence.split("-").map(Number);
  return y * 12 + (m - 1);
}

/** Número da parcela (1-based) que cai na competência; fora do intervalo devolve null. */
export function installmentNumberFor(startCompetence: string, totalInstallments: number, competence: string): number | null {
  const n = monthIndex(competence) - monthIndex(startCompetence) + 1;
  return n >= 1 && n <= totalInstallments ? n : null;
}

/** RN11: competência (YYYY-MM) da última parcela. */
export function debtEndCompetence(startCompetence: string, totalInstallments: number): string {
  return addMonths(startCompetence, Math.max(0, totalInstallments - 1));
}

/**
 * O valor total da dívida é fixo: o nº de parcelas deriva dele. Parcelas já pagas contam pelo valor
 * da parcela; o que falta é dividido pelo valor da parcela, arredondando para cima.
 */
export function derivedInstallments(totalCents: number, installmentCents: number, paidInstallments: number): number {
  if (installmentCents <= 0) return Math.max(1, paidInstallments);
  const left = Math.max(0, totalCents - paidInstallments * installmentCents);
  return Math.max(1, paidInstallments + Math.ceil(left / installmentCents));
}

/** Valor da parcela n: todas iguais, exceto a última, que leva o resto para fechar o total. */
export function installmentAmountFor(
  d: { totalAmountCents: number; installmentAmountCents: number; totalInstallments: number },
  n: number,
): number {
  if (n < d.totalInstallments) return d.installmentAmountCents;
  return Math.max(0, d.totalAmountCents - (d.totalInstallments - 1) * d.installmentAmountCents);
}

export function debtStatusFor(paidInstallments: number, totalInstallments: number): "OPEN" | "PAID" {
  return paidInstallments >= totalInstallments ? "PAID" : "OPEN";
}

export interface DebtProgress {
  pct: number;
  paidInstallments: number;
  remainingInstallments: number;
  remainingCents: number;
  paidCents: number;
  endCompetence: string;
  completed: boolean;
}

/** RN11: parcelas pagas/restantes, saldo a pagar (parcelas restantes × valor) e mês de término. */
export function debtProgress(d: {
  totalAmountCents: number;
  totalInstallments: number;
  paidInstallments: number;
  installmentAmountCents: number;
  startCompetence: string;
}): DebtProgress {
  const paid = Math.min(Math.max(0, d.paidInstallments), d.totalInstallments);
  const remaining = d.totalInstallments - paid;
  const paidCents = remaining === 0 ? d.totalAmountCents : paid * d.installmentAmountCents;
  return {
    pct: d.totalInstallments > 0 ? Math.round((paid / d.totalInstallments) * 100) : 0,
    paidInstallments: paid,
    remainingInstallments: remaining,
    remainingCents: Math.max(0, d.totalAmountCents - paidCents),
    paidCents,
    endCompetence: debtEndCompetence(d.startCompetence, d.totalInstallments),
    completed: remaining === 0,
  };
}

/** RN05: parcela paga conta +1; pendente não altera o contador. */
export function debtPaidDelta(status: "PENDING" | "PAID"): number {
  return status === "PAID" ? 1 : 0;
}

/** A parcela da competência só é projetada se ainda não foi paga pelo contador. */
export function shouldProjectInstallment(d: {
  startCompetence: string;
  totalInstallments: number;
  paidInstallments: number;
  status: "OPEN" | "PAID";
}, competence: string): number | null {
  if (d.status !== "OPEN") return null;
  const n = installmentNumberFor(d.startCompetence, d.totalInstallments, competence);
  return n !== null && n > d.paidInstallments ? n : null;
}
