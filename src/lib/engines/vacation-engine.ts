/** RN20: férias e 13º salário. Funções puras, valores em centavos. */

/** Diferença das férias sobre o salário normal do mês: vira renda extra (caixa extra). */
export function vacationExtraCents(receivedCents: number, salaryCents: number): number {
  return Math.max(0, receivedCents - salaryCents);
}

export type ThirteenthMode = "SINGLE" | "TWO";

/**
 * Divide o 13º em uma parcela única ou em duas. Na divisão em duas, a 1ª parcela padrão é
 * metade (arredondada para cima) e a 2ª é o restante, então a soma sempre fecha o total.
 */
export function thirteenthParts(totalCents: number, mode: ThirteenthMode, firstCents?: number): number[] {
  if (mode === "SINGLE") return [totalCents];
  const first = firstCents ?? Math.ceil(totalCents / 2);
  return [first, totalCents - first];
}

export function thirteenthTitle(mode: ThirteenthMode, index: number): string {
  return mode === "SINGLE" ? "13º salário" : `13º salário (${index + 1}ª parcela)`;
}
