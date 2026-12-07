import { computeTitheCents } from "./budget-engine";
import type { RuleInput, TxDraft, TxInput } from "./types";

/** Data pura YYYY-MM-DD; dias além do fim do mês (ex.: 31 em fevereiro) caem no último dia. */
export function dueDateFor(competence: string, dayOfMonth: number): string {
  const [y, m] = competence.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const day = Math.min(Math.max(1, dayOfMonth), lastDay);
  return `${competence}-${String(day).padStart(2, "0")}`;
}

/**
 * Abertura de competência (fluxo crítico 1): gera um lançamento PENDING para cada regra
 * mensal ativa que ainda não tem lançamento na competência. Idempotente.
 *
 * Receitas recorrentes são o salário fixo: FIXED_SALARY, incidem na alocação 50/30/20
 * e no dízimo (a menos que a regra diga o contrário).
 *
 * Regras ANUAIS (provisão 1/12 + pagamento no referenceMonth) dependem das metas de
 * provisão e entram na Fase 3; por ora são ignoradas aqui.
 */
export function projectRecurring(params: {
  competence: string;
  rules: RuleInput[];
  /** IDs das regras que já geraram lançamento nesta competência. */
  existingRuleIds: ReadonlySet<string>;
}): TxDraft[] {
  const { competence, rules, existingRuleIds } = params;
  return rules
    .filter((r) => r.active && r.frequency === "MONTHLY" && !existingRuleIds.has(r.id))
    .map((r): TxDraft => {
      const isIncome = r.type === "INCOME";
      return {
        title: r.title,
        amountCents: r.amountCents,
        type: r.type,
        budgetGroup: r.budgetGroup,
        paymentMethod: r.paymentMethod,
        status: "PENDING",
        competence,
        dueDate: dueDateFor(competence, r.dayOfMonth),
        categoryId: r.categoryId ?? null,
        recurringRuleId: r.id,
        incomeSource: isIncome ? "FIXED_SALARY" : null,
        incideDizimo: isIncome ? (r.incideDizimo ?? true) : false,
        incideAlocacao: isIncome,
      };
    });
}

export interface ExistingTithe {
  id: string;
  amountCents: number;
  isManualOverride: boolean;
}

export type TitheSyncPlan =
  | { action: "none" }
  | { action: "create"; draft: TxDraft }
  | { action: "update"; id: string; amountCents: number }
  | { action: "delete"; id: string };

/**
 * RN01 — mantém o lançamento de dízimo da competência igual a 10% das receitas com
 * incideDizimo = true. Preserva o status do lançamento existente e, com ajuste manual
 * (isManualOverride), não mexe mais nele.
 */
export function planTitheSync(params: {
  competence: string;
  /** Receitas da competência (type INCOME). */
  incomes: (Pick<TxInput, "amountCents" | "incideDizimo"> & { dueDate?: string })[];
  existing: ExistingTithe | null;
}): TitheSyncPlan {
  const { competence, incomes, existing } = params;
  if (existing?.isManualOverride) return { action: "none" };

  const target = computeTitheCents(incomes);

  if (!existing) {
    if (target === 0) return { action: "none" };
    const dates = incomes.filter((i) => i.incideDizimo && i.dueDate).map((i) => i.dueDate as string);
    const dueDate = dates.length > 0 ? dates.sort()[0] : dueDateFor(competence, 10);
    return {
      action: "create",
      draft: {
        title: "Dízimo",
        amountCents: target,
        type: "EXPENSE",
        budgetGroup: "TITHE",
        paymentMethod: "PIX",
        status: "PENDING",
        competence,
        dueDate,
        incideDizimo: false,
        incideAlocacao: false,
      },
    };
  }

  if (target === 0) return { action: "delete", id: existing.id };
  if (target === existing.amountCents) return { action: "none" };
  return { action: "update", id: existing.id, amountCents: target };
}
