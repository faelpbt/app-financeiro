/** RN06: ranking de maiores gastos (ofensores). Funções puras, valores em centavos. */

export interface SpendTx {
  id: string;
  title: string;
  amountCents: number;
  type: "INCOME" | "EXPENSE";
  budgetGroup: "TITHE" | "NEEDS" | "LIFESTYLE" | "GOALS";
  recurringRuleId: string | null;
  debtId: string | null;
  goalId: string | null;
  installmentTotal: number | null;
  refundOfTransactionId: string | null;
  categoryId: string | null;
  categoryName: string | null;
  dueDate: string;
}

export type RankBy = "category" | "item";

export interface RankItem {
  key: string;
  label: string;
  totalCents: number;
  count: number;
  avgCents: number;
  /** Participação (0 a 100) no total de gastos variáveis do período. */
  sharePct: number;
  prevTotalCents: number;
  /** Variação em % sobre o período anterior; null quando não há base de comparação. */
  variationPct: number | null;
  txIds: string[];
}

export interface Ranking {
  items: RankItem[];
  totalCents: number;
  count: number;
}

export const NO_CATEGORY_LABEL = "Sem categoria";

/** Ignora maiúsculas, acentos e espaços extras: "Uber  Moto " e "uber moto" viram a mesma chave. */
export function normalizeTitle(title: string): string {
  return title
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Despesa variável avulsa (RN06): fora recorrências, dívidas, parcelados, aportes, dízimo e estornos.
 * O grupo Objetivos (GOALS) também fica de fora: é poupança, e o aporte de uma meta já excluída perde o goalId.
 */
export function isVariableSpend(t: SpendTx): boolean {
  return (
    t.type === "EXPENSE" &&
    t.budgetGroup !== "TITHE" &&
    t.budgetGroup !== "GOALS" &&
    t.recurringRuleId === null &&
    t.debtId === null &&
    t.goalId === null &&
    !(t.installmentTotal !== null && t.installmentTotal > 1) &&
    t.refundOfTransactionId === null &&
    t.amountCents > 0
  );
}

/** Filtra as despesas variáveis e abate delas os estornos ligados à compra original. */
export function variableSpends(txs: SpendTx[]): SpendTx[] {
  const refunded = new Map<string, number>();
  for (const t of txs) {
    if (t.type === "EXPENSE" && t.refundOfTransactionId !== null) {
      refunded.set(t.refundOfTransactionId, (refunded.get(t.refundOfTransactionId) ?? 0) + Math.abs(t.amountCents));
    }
  }
  return txs
    .filter(isVariableSpend)
    .map((t) => ({ ...t, amountCents: t.amountCents - (refunded.get(t.id) ?? 0) }))
    .filter((t) => t.amountCents > 0);
}

function groupKey(t: SpendTx, by: RankBy): { key: string; label: string } {
  if (by === "category") {
    return t.categoryId
      ? { key: t.categoryId, label: t.categoryName ?? NO_CATEGORY_LABEL }
      : { key: "sem-categoria", label: NO_CATEGORY_LABEL };
  }
  const key = normalizeTitle(t.title);
  return { key, label: t.title.trim().replace(/\s+/g, " ") };
}

function totalsByKey(txs: SpendTx[], by: RankBy): Map<string, number> {
  const m = new Map<string, number>();
  for (const t of txs) {
    const { key } = groupKey(t, by);
    m.set(key, (m.get(key) ?? 0) + t.amountCents);
  }
  return m;
}

/**
 * Ranking do maior para o menor. `current` e `previous` já devem ser as despesas variáveis
 * (use variableSpends) do período e do período anterior equivalente.
 */
export function rankSpending(current: SpendTx[], previous: SpendTx[], by: RankBy): Ranking {
  interface Group { total: number; txIds: string[]; labelVotes: Map<string, number> }
  const groups = new Map<string, Group>();
  for (const t of current) {
    const { key, label } = groupKey(t, by);
    const g: Group = groups.get(key) ?? { total: 0, txIds: [], labelVotes: new Map<string, number>() };
    g.total += t.amountCents;
    g.txIds.push(t.id);
    g.labelVotes.set(label, (g.labelVotes.get(label) ?? 0) + 1);
    groups.set(key, g);
  }
  const prevTotals = totalsByKey(previous, by);
  const totalCents = current.reduce((a, t) => a + t.amountCents, 0);

  const items: RankItem[] = [...groups.entries()].map(([key, g]) => {
    // O rótulo exibido é a grafia mais usada no grupo; em empate, a que apareceu primeiro.
    const label = [...g.labelVotes.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const prev = prevTotals.get(key) ?? 0;
    return {
      key,
      label,
      totalCents: g.total,
      count: g.txIds.length,
      avgCents: Math.round(g.total / g.txIds.length),
      sharePct: totalCents > 0 ? (g.total / totalCents) * 100 : 0,
      prevTotalCents: prev,
      variationPct: prev > 0 ? Math.round(((g.total - prev) / prev) * 1000) / 10 : null,
      txIds: g.txIds,
    };
  });
  items.sort((a, b) => b.totalCents - a.totalCents || a.label.localeCompare(b.label, "pt-BR"));
  return { items, totalCents, count: current.length };
}
