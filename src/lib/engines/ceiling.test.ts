import { describe, expect, it } from "vitest";
import { checkCategoryCeiling } from "./budget-engine";

describe("checkCategoryCeiling (RN09)", () => {
  it("sem teto nunca estoura", () => {
    expect(checkCategoryCeiling({ limitCents: null, spentCents: 999999, newCents: 1 })).toEqual({
      remainingCents: null,
      exceeds: false,
    });
  });

  it("Jogos com teto de R$ 500,00: R$ 450,00 gastos + R$ 50,00 chega exatamente ao teto", () => {
    expect(checkCategoryCeiling({ limitCents: 50000, spentCents: 45000, newCents: 5000 })).toEqual({
      remainingCents: 0,
      exceeds: false,
    });
  });

  it("estoura quando passa do teto", () => {
    const r = checkCategoryCeiling({ limitCents: 50000, spentCents: 45000, newCents: 5001 });
    expect(r.exceeds).toBe(true);
    expect(r.remainingCents).toBe(-1);
  });
});
