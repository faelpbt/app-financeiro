import { describe, expect, it } from "vitest";
import { thirteenthParts, thirteenthTitle, vacationExtraCents } from "./vacation-engine";

describe("vacation-engine (RN20)", () => {
  it("diferença das férias sobre o salário", () => {
    expect(vacationExtraCents(1100000, 881600)).toBe(218400);
  });

  it("férias menores que o salário não geram renda extra", () => {
    expect(vacationExtraCents(800000, 881600)).toBe(0);
  });

  it("13º de uma vez só gera uma parcela com o total", () => {
    expect(thirteenthParts(881600, "SINGLE")).toEqual([881600]);
  });

  it("13º em duas parcelas divide ao meio e a soma fecha o total", () => {
    const parts = thirteenthParts(100001, "TWO");
    expect(parts).toEqual([50001, 50000]);
    expect(parts[0] + parts[1]).toBe(100001);
  });

  it("1ª parcela informada define a 2ª pelo restante", () => {
    expect(thirteenthParts(881600, "TWO", 300000)).toEqual([300000, 581600]);
  });

  it("títulos das parcelas", () => {
    expect(thirteenthTitle("SINGLE", 0)).toBe("13º salário");
    expect(thirteenthTitle("TWO", 1)).toBe("13º salário (2ª parcela)");
  });
});
