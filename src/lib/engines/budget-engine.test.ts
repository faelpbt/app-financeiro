import { describe, expect, it } from "vitest";
import {
  calculateEmergencyReserve,
  calculateEssentialCost,
  computeAllocation,
  computeTitheCents,
  extraCashAvailableCents,
  extraCashNetCents,
  savingsRatePct,
  summarizeMonth,
} from "./budget-engine";
import type { TxInput } from "./types";

const salary = {
  type: "INCOME",
  amountCents: 720000,
  budgetGroup: "GOALS",
  status: "PAID",
  incomeSource: "FIXED_SALARY",
  incideDizimo: true,
  incideAlocacao: true,
} satisfies TxInput;

const thirteenth = {
  type: "INCOME",
  amountCents: 360000,
  budgetGroup: "GOALS",
  status: "PAID",
  incomeSource: "EXTRA_INCOME",
  incideDizimo: true,
  incideAlocacao: false,
} satisfies TxInput;

describe("RN18 (1) — dízimo e 50/30/20", () => {
  it("salário de R$ 7.200,00 gera dízimo de R$ 720,00 e base de R$ 6.480,00", () => {
    expect(computeTitheCents([salary])).toBe(72000);
    const a = computeAllocation([salary]);
    expect(a.baseCents).toBe(648000);
    expect(a.needsCapCents).toBe(324000);
    expect(a.lifestyleCapCents).toBe(194400);
    expect(a.goalsCapCents).toBe(129600);
  });

  it("13º de R$ 3.600,00 gera R$ 360,00 de dízimo e R$ 3.240,00 de caixa extra sem mexer nos tetos", () => {
    const incomes = [salary, thirteenth];
    expect(computeTitheCents([thirteenth])).toBe(36000);
    expect(extraCashNetCents(incomes)).toBe(324000);
    const a = computeAllocation(incomes);
    expect(a.baseCents).toBe(648000);
    expect(a.needsCapCents + a.lifestyleCapCents + a.goalsCapCents).toBe(a.baseCents);
  });

  it("13º pendente não entra no caixa extra", () => {
    expect(extraCashNetCents([salary, { ...thirteenth, status: "PENDING" }])).toBe(0);
  });

  it("aporte financiado pela renda extra reduz o caixa extra disponível", () => {
    const aporte: TxInput = {
      type: "EXPENSE",
      amountCents: 100000,
      budgetGroup: "GOALS",
      status: "PAID",
      goalId: "meta-1",
      fundedByTransactionId: "13o",
    };
    expect(extraCashAvailableCents([salary, thirteenth, aporte])).toBe(224000);
  });

  it("tetos somam sempre a base, mesmo com centavos quebrados", () => {
    const a = computeAllocation([{ amountCents: 100001, incideDizimo: false, incideAlocacao: true }]);
    expect(a.needsCapCents + a.lifestyleCapCents + a.goalsCapCents).toBe(a.baseCents);
  });
});

describe("RN18 (6) — taxa de poupança real", () => {
  it("aporte de R$ 1.296,00 sobre R$ 6.480,00 é exatamente 20,00%", () => {
    expect(savingsRatePct(129600, 648000)).toBe(20);
  });

  it("sem renda a taxa é zero", () => {
    expect(savingsRatePct(1000, 0)).toBe(0);
  });
});

describe("RN18 (7) — custo essencial e reserva no primeiro acesso", () => {
  it("sem histórico nem recorrências: 50% da base, reserva de R$ 9.720,00 e aporte de R$ 810,00", () => {
    const base = computeAllocation([salary]).baseCents;
    const essential = calculateEssentialCost({
      previousNeedsCents: [],
      activeNeedsRules: [],
      allocableBaseCents: base,
    });
    expect(essential).toEqual({ cents: 324000, source: "NEEDS_CAP" });

    const reserve = calculateEmergencyReserve({
      essentialCostCents: essential.cents,
      minEmergencyMonths: 3,
      currentCents: 0,
      allocableBaseCents: base,
    });
    expect(reserve.targetCents).toBe(972000);
    expect(reserve.suggestedMonthlyCents).toBe(81000);
  });

  it("limita o aporte sugerido ao teto de 20%", () => {
    const reserve = calculateEmergencyReserve({
      essentialCostCents: 324000,
      minEmergencyMonths: 12,
      currentCents: 0,
      allocableBaseCents: 648000,
    });
    expect(reserve.suggestedMonthlyCents).toBe(129600);
  });

  it("cascata: 3 meses de histórico, histórico parcial, recorrências e teto", () => {
    const base = 648000;
    expect(
      calculateEssentialCost({ previousNeedsCents: [300000, 270000, 330000], activeNeedsRules: [], allocableBaseCents: base }),
    ).toEqual({ cents: 300000, source: "HISTORY_3M" });
    expect(
      calculateEssentialCost({ previousNeedsCents: [300000, 200000], activeNeedsRules: [], allocableBaseCents: base }),
    ).toEqual({ cents: 250000, source: "HISTORY_PARTIAL" });
    expect(
      calculateEssentialCost({
        previousNeedsCents: [],
        activeNeedsRules: [
          { amountCents: 100000, frequency: "MONTHLY" },
          { amountCents: 120000, frequency: "ANNUAL" },
        ],
        allocableBaseCents: base,
      }),
    ).toEqual({ cents: 110000, source: "RECURRING_RULES" });
  });
});

describe("resumo da competência", () => {
  it("separa salário e renda extra, abate o dízimo e calcula o saldo livre", () => {
    const tithe: TxInput = { type: "EXPENSE", amountCents: 72000, budgetGroup: "TITHE", status: "PAID" };
    const rent: TxInput = { type: "EXPENSE", amountCents: 150000, budgetGroup: "NEEDS", status: "PAID" };
    const pending: TxInput = { type: "EXPENSE", amountCents: 50000, budgetGroup: "NEEDS", status: "PENDING" };
    const s = summarizeMonth([salary, tithe, rent, pending]);
    expect(s.receitaTotalCents).toBe(720000);
    expect(s.rendaLiquidaCents).toBe(648000);
    expect(s.saidasCents).toBe(200000);
    expect(s.saidasPagasCents).toBe(150000);
    expect(s.saidasPendentesCents).toBe(50000);
    expect(s.saldoLivreCents).toBe(448000);
  });
});
