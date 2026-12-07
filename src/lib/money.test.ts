import { describe, expect, it } from "vitest";
import { formatBRL, parseBRLToCents, splitInstallments } from "./money";

describe("money", () => {
  it("formata centavos em reais", () => {
    expect(formatBRL(123456).replace(/\s/g, " ")).toBe("R$ 1.234,56");
  });

  it("converte texto em centavos", () => {
    expect(parseBRLToCents("1.234,56")).toBe(123456);
    expect(parseBRLToCents("R$ 10,5")).toBe(1050);
    expect(parseBRLToCents("abc")).toBeNull();
  });

  it("parcela com sobra de centavos nas primeiras parcelas", () => {
    const parts = splitInstallments(1000, 3);
    expect(parts).toEqual([334, 333, 333]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(1000);
  });
});
