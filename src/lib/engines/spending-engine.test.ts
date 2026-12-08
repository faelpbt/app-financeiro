import { describe, expect, it } from "vitest";
import { isVariableSpend, normalizeTitle, rankSpending, variableSpends, type SpendTx } from "./spending-engine";

let n = 0;
function tx(over: Partial<SpendTx>): SpendTx {
  n += 1;
  return {
    id: `t${n}`,
    title: "Mercado",
    amountCents: 10000,
    type: "EXPENSE",
    budgetGroup: "NEEDS",
    recurringRuleId: null,
    debtId: null,
    goalId: null,
    installmentTotal: null,
    refundOfTransactionId: null,
    categoryId: null,
    categoryName: null,
    dueDate: "2027-02-10",
    ...over,
  };
}

describe("spending-engine (RN06)", () => {
  it("normaliza maiúsculas, acentos e espaços extras", () => {
    expect(normalizeTitle("  Uber   Moto ")).toBe("uber moto");
    expect(normalizeTitle("CAFÉ")).toBe("cafe");
  });

  it("considera só despesa variável avulsa", () => {
    expect(isVariableSpend(tx({}))).toBe(true);
    expect(isVariableSpend(tx({ type: "INCOME" }))).toBe(false);
    expect(isVariableSpend(tx({ recurringRuleId: "r" }))).toBe(false);
    expect(isVariableSpend(tx({ debtId: "d" }))).toBe(false);
    expect(isVariableSpend(tx({ goalId: "g" }))).toBe(false);
    expect(isVariableSpend(tx({ budgetGroup: "TITHE" }))).toBe(false);
    // aporte de meta já excluída: sem goalId, mas continua no grupo Objetivos
    expect(isVariableSpend(tx({ budgetGroup: "GOALS", goalId: null }))).toBe(false);
    expect(isVariableSpend(tx({ installmentTotal: 4 }))).toBe(false);
    expect(isVariableSpend(tx({ installmentTotal: 1 }))).toBe(true);
  });

  it("estorno abate a compra original e some do ranking", () => {
    const compra = tx({ id: "c1", title: "Roupa", amountCents: 30000 });
    const estorno = tx({ id: "e1", title: "Estorno", amountCents: -10000, refundOfTransactionId: "c1" });
    const v = variableSpends([compra, estorno]);
    expect(v).toHaveLength(1);
    expect(v[0].amountCents).toBe(20000);
  });

  it("agrupa corridas do mesmo item e calcula total, quantidade, ticket e participação", () => {
    const cur = variableSpends([
      tx({ title: "Uber Moto", amountCents: 1500 }),
      tx({ title: "uber  moto", amountCents: 2500 }),
      tx({ title: "iFood", amountCents: 6000 }),
    ]);
    const r = rankSpending(cur, [], "item");
    expect(r.totalCents).toBe(10000);
    expect(r.items.map((i) => i.label)).toEqual(["iFood", "Uber Moto"]);
    const uber = r.items[1];
    expect(uber.totalCents).toBe(4000);
    expect(uber.count).toBe(2);
    expect(uber.avgCents).toBe(2000);
    expect(uber.sharePct).toBeCloseTo(40, 5);
    expect(r.items.reduce((a, i) => a + i.sharePct, 0)).toBeCloseTo(100, 5);
  });

  it("agrupa por categoria, com 'Sem categoria' para lançamentos sem categoria", () => {
    const cur = variableSpends([
      tx({ categoryId: "c1", categoryName: "Mercado", amountCents: 5000 }),
      tx({ categoryId: "c1", categoryName: "Mercado", amountCents: 3000 }),
      tx({ amountCents: 1000 }),
    ]);
    const r = rankSpending(cur, [], "category");
    expect(r.items.map((i) => [i.label, i.totalCents])).toEqual([["Mercado", 8000], ["Sem categoria", 1000]]);
  });

  it("variação sobre o período anterior, sem base quando não havia gasto", () => {
    const cur = variableSpends([tx({ title: "Uber", amountCents: 12000 }), tx({ title: "Cinema", amountCents: 5000 })]);
    const prev = variableSpends([tx({ title: "Uber", amountCents: 10000 })]);
    const r = rankSpending(cur, prev, "item");
    const uber = r.items.find((i) => i.label === "Uber");
    const cinema = r.items.find((i) => i.label === "Cinema");
    expect(uber?.variationPct).toBe(20);
    expect(uber?.prevTotalCents).toBe(10000);
    expect(cinema?.variationPct).toBeNull();
  });
});
