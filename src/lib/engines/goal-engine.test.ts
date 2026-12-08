import { describe, expect, it } from "vitest";
import { estimatedCompletion, goalBalanceDelta, goalProgress, goalStatusFor, netSavingsCents } from "./goal-engine";

describe("progresso de metas (RF07)", () => {
  it("Entrada da moto: R$ 10.000,00 com R$ 2.500,00 e aporte de R$ 500,00", () => {
    const p = goalProgress({ targetCents: 1000000, currentCents: 250000, monthlyCents: 50000 });
    expect(p).toEqual({ pct: 25, remainingCents: 750000, monthsLeft: 15, completed: false });
  });
  it("sem aporte planejado não há previsão de meses", () => {
    expect(goalProgress({ targetCents: 100000, currentCents: 0, monthlyCents: 0 }).monthsLeft).toBeNull();
  });
  it("meta atingida fica concluída e sem meses restantes", () => {
    const p = goalProgress({ targetCents: 100000, currentCents: 120000, monthlyCents: 10000 });
    expect(p.pct).toBe(100);
    expect(p.completed).toBe(true);
    expect(p.monthsLeft).toBe(0);
  });
  it("status: concluída ao alcançar o alvo e volta a ativa depois de um resgate", () => {
    expect(goalStatusFor(100000, 100000)).toBe("COMPLETED");
    expect(goalStatusFor(99999, 100000)).toBe("ACTIVE");
  });
  it("competência estimada de conclusão", () => {
    expect(estimatedCompletion("2026-12", 3)).toBe("2027-03");
    expect(estimatedCompletion("2026-12", null)).toBeNull();
  });
});

describe("saldo e taxa de poupança (RN05, RN16)", () => {
  it("só lançamentos pagos mexem no saldo; resgate é negativo", () => {
    expect(goalBalanceDelta({ status: "PAID", amountCents: 20000 })).toBe(20000);
    expect(goalBalanceDelta({ status: "PENDING", amountCents: 20000 })).toBe(0);
    expect(goalBalanceDelta({ status: "PAID", amountCents: -5000 })).toBe(-5000);
  });
  it("aportes líquidos excluem fundos de provisão e deduzem resgates", () => {
    const sinking = new Set(["fundo"]);
    const net = netSavingsCents(
      [
        { goalId: "reserva", status: "PAID", amountCents: 100000 },
        { goalId: "reserva", status: "PAID", amountCents: -20000 },
        { goalId: "fundo", status: "PAID", amountCents: 50000 },
        { goalId: "reserva", status: "PENDING", amountCents: 30000 },
        { goalId: null, status: "PAID", amountCents: 99999 },
      ],
      sinking,
    );
    expect(net).toBe(80000);
  });
});
