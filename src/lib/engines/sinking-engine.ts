/** RN16: fundos de provisão (despesas anuais/sazonais) — funções puras. */

/** Provisão mensal de 1/12 (arredonda para cima; o saldo do fundo cobre o pagamento integral). */
export function monthlyProvisionCents(annualCents: number): number {
  return Math.ceil(annualCents / 12);
}

/** O mês de vencimento (referenceMonth 1–12) da competência YYYY-MM. */
export function isReferenceMonth(competence: string, referenceMonth: number | null | undefined): boolean {
  return referenceMonth != null && Number(competence.slice(5, 7)) === referenceMonth;
}

/** Quanto do pagamento sai do fundo; o excedente (fundo ainda incompleto) pesa no orçamento do mês. */
export function coveredByFund(paymentCents: number, fundBalanceCents: number): number {
  return Math.max(0, Math.min(paymentCents, fundBalanceCents));
}

/** Meses que faltam até o vencimento (0 = vence neste mês). */
export function monthsUntilReference(competence: string, referenceMonth: number): number {
  const m = Number(competence.slice(5, 7));
  return (referenceMonth - m + 12) % 12;
}
