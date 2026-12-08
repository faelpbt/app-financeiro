import { describe, expect, it } from "vitest";
import { coveredByFund, isReferenceMonth, monthlyProvisionCents, monthsUntilReference } from "./sinking-engine";

describe("sinking-engine", () => {
  it("provisão mensal é 1/12 arredondado para cima", () => {
    expect(monthlyProvisionCents(120000)).toBe(10000);
    expect(monthlyProvisionCents(100000)).toBe(8334);
  });

  it("identifica o mês de vencimento", () => {
    expect(isReferenceMonth("2027-03", 3)).toBe(true);
    expect(isReferenceMonth("2027-04", 3)).toBe(false);
    expect(isReferenceMonth("2027-04", null)).toBe(false);
  });

  it("o fundo cobre até o saldo disponível", () => {
    expect(coveredByFund(120000, 120000)).toBe(120000);
    expect(coveredByFund(120000, 50000)).toBe(50000);
    expect(coveredByFund(120000, 0)).toBe(0);
    expect(coveredByFund(120000, 200000)).toBe(120000);
  });

  it("conta os meses até o vencimento", () => {
    expect(monthsUntilReference("2026-12", 3)).toBe(3);
    expect(monthsUntilReference("2026-03", 3)).toBe(0);
    expect(monthsUntilReference("2026-04", 3)).toBe(11);
  });
});
