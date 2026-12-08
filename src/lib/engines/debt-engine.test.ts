import { describe, expect, it } from "vitest";
import {
  debtEndCompetence,
  derivedInstallments,
  installmentAmountFor,
  debtPaidDelta,
  debtProgress,
  debtStatusFor,
  installmentNumberFor,
  shouldProjectInstallment,
} from "./debt-engine";

describe("debt-engine", () => {
  it("numera a parcela pela competência", () => {
    expect(installmentNumberFor("2026-10", 12, "2026-10")).toBe(1);
    expect(installmentNumberFor("2026-10", 12, "2027-02")).toBe(5);
    expect(installmentNumberFor("2026-10", 12, "2026-09")).toBeNull();
    expect(installmentNumberFor("2026-10", 12, "2027-10")).toBeNull();
  });

  it("calcula o mês de término (RN11)", () => {
    expect(debtEndCompetence("2026-10", 12)).toBe("2027-09");
    expect(debtEndCompetence("2026-12", 1)).toBe("2026-12");
  });

  it("calcula progresso e saldo restante", () => {
    const p = debtProgress({ totalAmountCents: 250000, totalInstallments: 10, paidInstallments: 4, installmentAmountCents: 25000, startCompetence: "2026-08" });
    expect(p).toMatchObject({ pct: 40, remainingInstallments: 6, remainingCents: 150000, paidCents: 100000, endCompetence: "2027-05", completed: false });
  });

  it("limita parcelas pagas ao total e marca concluída", () => {
    const p = debtProgress({ totalAmountCents: 300, totalInstallments: 3, paidInstallments: 9, installmentAmountCents: 100, startCompetence: "2026-01" });
    expect(p.remainingInstallments).toBe(0);
    expect(p.remainingCents).toBe(0);
    expect(p.completed).toBe(true);
  });

  it("mantém o total fixo: parcela maior reduz a quantidade de parcelas", () => {
    expect(derivedInstallments(60000, 10000, 0)).toBe(6);
    expect(derivedInstallments(60000, 12000, 0)).toBe(5);
    expect(derivedInstallments(60000, 25000, 0)).toBe(3);
    expect(derivedInstallments(60000, 12000, 1)).toBe(5);
    expect(derivedInstallments(60000, 10000, 6)).toBe(6);
  });

  it("a última parcela leva o resto", () => {
    const d = { totalAmountCents: 60000, installmentAmountCents: 25000, totalInstallments: 3 };
    expect(installmentAmountFor(d, 1)).toBe(25000);
    expect(installmentAmountFor(d, 2)).toBe(25000);
    expect(installmentAmountFor(d, 3)).toBe(10000);
    expect(installmentAmountFor({ totalAmountCents: 60000, installmentAmountCents: 12000, totalInstallments: 5 }, 5)).toBe(12000);
  });

  it("define o status pela contagem", () => {
    expect(debtStatusFor(2, 3)).toBe("OPEN");
    expect(debtStatusFor(3, 3)).toBe("PAID");
  });

  it("delta de parcela paga", () => {
    expect(debtPaidDelta("PAID")).toBe(1);
    expect(debtPaidDelta("PENDING")).toBe(0);
  });

  it("projeta só parcelas ainda não pagas pelo contador", () => {
    const d = { startCompetence: "2026-09", totalInstallments: 6, paidInstallments: 3, status: "OPEN" as const };
    expect(shouldProjectInstallment(d, "2026-11")).toBeNull(); // parcela 3, já paga
    expect(shouldProjectInstallment(d, "2026-12")).toBe(4);
    expect(shouldProjectInstallment(d, "2027-03")).toBeNull(); // além do fim
    expect(shouldProjectInstallment({ ...d, status: "PAID" }, "2026-12")).toBeNull();
  });
});
