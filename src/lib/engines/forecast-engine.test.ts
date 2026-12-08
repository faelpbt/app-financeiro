import { describe, expect, it } from "vitest";
import { forecastClosing, monthProgress, simulateSpend, variableMonthlyAverage, type ForecastTx } from "./forecast-engine";

const exp = (amountCents: number, status: "PAID" | "PENDING", over: Partial<ForecastTx> = {}): ForecastTx => ({
  type: "EXPENSE",
  amountCents,
  status,
  budgetGroup: "NEEDS",
  fundedByTransactionId: null,
  ...over,
});

describe("forecastClosing (RN14)", () => {
  const base = {
    allocableCents: 648000,
    txs: [exp(250000, "PAID"), exp(180000, "PENDING")],
    variableMonthlyAvgCents: 120000,
    daysInMonth: 30,
    daysRemaining: 15,
    marginCents: 30000,
  };

  it("reproduz o exemplo do DRS: saldo projetado de R$ 1.580,00", () => {
    const f = forecastClosing(base);
    expect(f.variableRemainingCents).toBe(60000);
    expect(f.projectedCents).toBe(158000);
    expect(f.safeToSpendCents).toBe(128000);
    expect(f.dailySafeCents).toBe(8533);
  });

  it("gasto simulado de R$ 1.400,00 cai abaixo da margem com déficit de R$ 120,00", () => {
    const s = simulateSpend(forecastClosing(base), 140000);
    expect(s.projectedAfterCents).toBe(18000);
    expect(s.level).toBe("BELOW_MARGIN");
    expect(s.deficitCents).toBe(12000);
    expect(s.maxSafeCents).toBe(128000);
  });

  it("gasto que estoura o saldo é NEGATIVE; gasto pequeno é OK", () => {
    const f = forecastClosing(base);
    expect(simulateSpend(f, 200000).level).toBe("NEGATIVE");
    expect(simulateSpend(f, 10000).level).toBe("OK");
  });

  it("ignora dízimo e lançamentos pagos com o caixa extra", () => {
    const f = forecastClosing({
      ...base,
      txs: [exp(250000, "PAID"), exp(90000, "PENDING", { budgetGroup: "TITHE" }), exp(50000, "PENDING", { fundedByTransactionId: "x" })],
      variableMonthlyAvgCents: 0,
    });
    expect(f.pendingCents).toBe(0);
    expect(f.projectedCents).toBe(398000);
  });

  it("mês passado não projeta gasto variável restante e dias seguros são zero", () => {
    const f = forecastClosing({ ...base, daysRemaining: 0 });
    expect(f.variableRemainingCents).toBe(0);
    expect(f.dailySafeCents).toBe(0);
  });
});

describe("monthProgress e média variável", () => {
  it("calcula os dias restantes contando hoje", () => {
    expect(monthProgress("2026-12", "2026-12-07")).toEqual({ daysInMonth: 31, daysRemaining: 25 });
    expect(monthProgress("2026-11", "2026-12-07").daysRemaining).toBe(0);
    expect(monthProgress("2027-01", "2026-12-07").daysRemaining).toBe(31);
  });

  it("média ignora meses sem gasto variável", () => {
    expect(variableMonthlyAverage([100000, 0, 50000])).toBe(75000);
    expect(variableMonthlyAverage([0, 0, 0])).toBe(0);
  });
});
