import { describe, expect, it } from "vitest";
import { addMonths, isValidCompetence } from "./competence";

describe("competence", () => {
  it("soma meses atravessando o ano", () => {
    expect(addMonths("2026-11", 3)).toBe("2027-02");
    expect(addMonths("2026-01", -1)).toBe("2025-12");
  });

  it("valida o formato", () => {
    expect(isValidCompetence("2026-12")).toBe(true);
    expect(isValidCompetence("2026-13")).toBe(false);
  });
});
