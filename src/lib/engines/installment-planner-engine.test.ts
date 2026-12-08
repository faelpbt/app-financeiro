import { describe, expect, it } from "vitest";
import { capacityAt, planInstallments, windowCapacity, type PlannerInput } from "./installment-planner-engine";

const input = (over: Partial<PlannerInput> = {}): PlannerInput => ({
  currentCompetence: "2026-12",
  allocableCents: 648000,
  fixedMonthlyCents: 200000,
  variableAvgCents: 120000,
  marginCents: 30000,
  maxCommitmentPct: 30,
  existingParcelsCents: {},
  reserve: { present: true, currentCents: 972000, monthlyContributionCents: 0, floorCents: 972000 },
  cardAvailableCents: 1000000,
  ...over,
});

describe("planInstallments (RN15)", () => {
  it("capacidade = menor entre teto de comprometimento e margem mínima", () => {
    expect(capacityAt(input(), "2026-12")).toBe(194400);
    expect(capacityAt(input({ allocableCents: 400000 }), "2026-12")).toBe(50000);
    expect(capacityAt(input({ existingParcelsCents: { "2026-12": 150000 } }), "2026-12")).toBe(44400);
  });

  it("diagnóstico: início imediato, limite de parcela e total limitado pelo cartão", () => {
    const r = planInstallments(input());
    expect(r.ok).toBe(true);
    expect(r.startCompetence).toBe("2026-12");
    expect(r.maxInstallmentCents).toBe(194400);
    expect(r.maxTotalCents).toBe(1000000);
    expect(r.grid.map((g) => g.n)).toEqual([3, 6, 10, 12]);
    expect(r.grid[0].maxTotalCents).toBe(583200);
    expect(r.recommendedInstallments).toBe(6);
  });

  it("parcelas vigentes reduzem a capacidade só nos meses em que existem", () => {
    const i = input({ existingParcelsCents: { "2026-12": 150000, "2027-01": 150000, "2027-02": 150000 } });
    expect(windowCapacity(i, "2026-12", 12)).toBe(44400);
    expect(windowCapacity(i, "2027-03", 12)).toBe(194400);
  });

  it("reserva abaixo do piso adia o início até o aporte planejado completar", () => {
    const r = planInstallments(
      input({ reserve: { present: true, currentCents: 0, monthlyContributionCents: 100000, floorCents: 300000 } }),
    );
    expect(r.reserveOkNow).toBe(false);
    expect(r.reserveReadyCompetence).toBe("2027-03");
    expect(r.startCompetence).toBe("2027-03");
  });

  it("sem aporte e abaixo do piso: não atinge no horizonte; sem meta de reserva: bloqueia", () => {
    const below = planInstallments(
      input({ reserve: { present: true, currentCents: 0, monthlyContributionCents: 0, floorCents: 300000 } }),
    );
    expect(below.reason).toBe("RESERVE_BELOW_FLOOR");
    expect(planInstallments(input({ reserve: { present: false, currentCents: 0, monthlyContributionCents: 0, floorCents: 0 } })).reason).toBe("NO_RESERVE");
  });

  it("sem folga financeira devolve NO_CAPACITY", () => {
    expect(planInstallments(input({ allocableCents: 300000 })).reason).toBe("NO_CAPACITY");
  });

  it("compra específica: menor quantidade de parcelas viável", () => {
    const r = planInstallments(input(), { totalCents: 600000 });
    expect(r.ok).toBe(true);
    expect(r.recommendedInstallments).toBe(4);
    expect(r.installmentCents).toBe(150000);
    expect(r.startCompetence).toBe("2026-12");
  });

  it("compra com quantidade escolhida que não cabe agora empurra o início", () => {
    const i = input({ existingParcelsCents: { "2026-12": 150000, "2027-01": 150000 } });
    const r = planInstallments(i, { totalCents: 300000, installments: 3 });
    expect(r.startCompetence).toBe("2027-02");
  });

  it("compra maior que o limite do cartão é recusada", () => {
    expect(planInstallments(input(), { totalCents: 1500000 }).reason).toBe("CARD_LIMIT");
  });
});
