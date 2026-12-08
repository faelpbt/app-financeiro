import { describe, expect, it } from "vitest";
import {
  addMonthsToDate,
  availableLimit,
  buildCardPurchase,
  installmentProgress,
  invoiceCompetence,
  invoiceDueDate,
  leisureVersusCardLimit,
} from "./card-engine";

describe("competência da fatura (RN04)", () => {
  it("compra até o dia do fechamento fica na fatura do mês", () => {
    expect(invoiceCompetence("2026-12-20", 20)).toBe("2026-12");
    expect(invoiceCompetence("2026-12-05", 20)).toBe("2026-12");
  });
  it("compra depois do fechamento vai para o mês seguinte, inclusive virando o ano", () => {
    expect(invoiceCompetence("2026-12-21", 20)).toBe("2027-01");
    expect(invoiceCompetence("2026-06-25", 20)).toBe("2026-07");
  });
  it("fechamento dia 31 em mês curto vale o último dia", () => {
    expect(invoiceCompetence("2027-04-30", 31)).toBe("2027-04");
  });
  it("vencimento: depois do fechamento é no mesmo mês, antes é no seguinte", () => {
    expect(invoiceDueDate("2026-12", 20, 28)).toBe("2026-12-28");
    expect(invoiceDueDate("2026-12", 25, 5)).toBe("2027-01-05");
  });
  it("soma meses a uma data limitando o dia", () => {
    expect(addMonthsToDate("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonthsToDate("2026-11-15", 3)).toBe("2027-02-15");
  });
});

describe("compra no cartão (RN04, UC07)", () => {
  const base = { title: "TV", purchaseDate: "2026-12-10", closingDay: 20, cardId: "c1", categoryId: null, budgetGroup: "LIFESTYLE" as const };

  it("R$ 100,00 em 3x: 33,34 / 33,33 / 33,33 (RN18)", () => {
    const drafts = buildCardPurchase({ ...base, installments: 3, totalCents: 10000 });
    expect(drafts.map((d) => d.amountCents)).toEqual([3334, 3333, 3333]);
    expect(drafts.reduce((a, d) => a + d.amountCents, 0)).toBe(10000);
  });
  it("parcelas em competências consecutivas, com numeração e mês de término", () => {
    const drafts = buildCardPurchase({ ...base, purchaseDate: "2026-12-21", installments: 3, totalCents: 9000 });
    expect(drafts.map((d) => d.competence)).toEqual(["2027-01", "2027-02", "2027-03"]);
    expect(drafts.map((d) => d.installmentCurrent)).toEqual([1, 2, 3]);
    expect(drafts.every((d) => d.installmentTotal === 3 && d.endCompetence === "2027-03")).toBe(true);
  });
  it("valor da parcela informado (compra com juros) vale para todas", () => {
    const drafts = buildCardPurchase({ ...base, installments: 4, installmentCents: 2500 });
    expect(drafts.map((d) => d.amountCents)).toEqual([2500, 2500, 2500, 2500]);
  });
  it("à vista gera um lançamento sem dados de parcela", () => {
    const [d] = buildCardPurchase({ ...base, installments: 1, totalCents: 5000 });
    expect(d.installmentCurrent).toBeNull();
    expect(d.endCompetence).toBeNull();
    expect(d.competence).toBe("2026-12");
  });
});

describe("limite real e parcelamentos (RN03, RN11)", () => {
  it("limite total menos tudo que está em aberto", () => {
    expect(availableLimit({ limitCents: 260000, unpaidCents: 85000 })).toBe(175000);
  });
  it("progresso do parcelamento", () => {
    const p = installmentProgress([
      { status: "PAID", competence: "2026-12" },
      { status: "PENDING", competence: "2027-01" },
      { status: "PENDING", competence: "2027-02" },
    ]);
    expect(p).toEqual({ total: 3, paid: 1, remaining: 2, endCompetence: "2027-02" });
  });
});

describe("lazer x limite do cartão (RN12)", () => {
  it("teto de lazer R$ 3.000,00 e limite R$ 2.600,00 → R$ 400,00 para metas", () => {
    expect(leisureVersusCardLimit({ lifestyleCapCents: 300000, availableCardLimitCents: 260000 })).toEqual({
      cardUseCents: 260000,
      toGoalsCents: 40000,
    });
  });
  it("limite maior que o teto não gera excedente", () => {
    expect(leisureVersusCardLimit({ lifestyleCapCents: 100000, availableCardLimitCents: 500000 })).toEqual({
      cardUseCents: 100000,
      toGoalsCents: 0,
    });
  });
});
