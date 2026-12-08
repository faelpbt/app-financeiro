import { describe, expect, it } from "vitest";
import {
  achievementPercent,
  netOfTithe,
  periodCompetences,
  realIncreasePercent,
  resolveTargetCents,
} from "./income-goal-engine";

describe("income-goal-engine", () => {
  it("lista as competências do período", () => {
    expect(periodCompetences("MONTH", "2026-12")).toEqual(["2026-12"]);
    expect(periodCompetences("QUARTER", "2026-11")).toEqual(["2026-10", "2026-11", "2026-12"]);
    expect(periodCompetences("SEMESTER", "2026-05")).toHaveLength(6);
    expect(periodCompetences("SEMESTER", "2026-05")[0]).toBe("2026-01");
    expect(periodCompetences("YEAR", "2026-08")[11]).toBe("2026-12");
  });

  it("meta em valor fixo escala pelos meses", () => {
    const g = { mode: "FIXED_AMOUNT" as const, targetAmountCents: 150000, targetPercentage: null };
    expect(resolveTargetCents(g, 881600, 1)).toBe(150000);
    expect(resolveTargetCents(g, 881600, 3)).toBe(450000);
  });

  it("meta em % usa o salário base", () => {
    const g = { mode: "PERCENT_OF_SALARY" as const, targetAmountCents: null, targetPercentage: 20 };
    expect(resolveTargetCents(g, 881600, 1)).toBe(176320);
    expect(resolveTargetCents(g, 881600, 12)).toBe(2115840);
  });

  it("calcula atingimento e aumento real", () => {
    expect(achievementPercent(75000, 150000)).toBe(50);
    expect(achievementPercent(1, 0)).toBe(0);
    expect(realIncreasePercent(176320, 881600)).toBe(20);
    expect(realIncreasePercent(100, 0)).toBe(0);
  });

  it("líquido desconta o dízimo", () => {
    expect(netOfTithe(100000, true)).toBe(90000);
    expect(netOfTithe(100000, false)).toBe(100000);
  });
});
