import { describe, expect, it } from "vitest";
import { dueDateFor, planTitheSync, projectRecurring } from "./projection-engine";
import type { RuleInput } from "./types";

const base: RuleInput = {
  id: "r1",
  title: "Aluguel",
  amountCents: 150000,
  type: "EXPENSE",
  budgetGroup: "NEEDS",
  paymentMethod: "PIX",
  dayOfMonth: 5,
  frequency: "MONTHLY",
  active: true,
};

describe("dueDateFor", () => {
  it("usa o último dia quando o dia não existe no mês", () => {
    expect(dueDateFor("2027-02", 31)).toBe("2027-02-28");
    expect(dueDateFor("2028-02", 31)).toBe("2028-02-29");
    expect(dueDateFor("2027-03", 5)).toBe("2027-03-05");
  });
});

describe("projectRecurring", () => {
  it("gera lançamentos PENDING das regras mensais ativas", () => {
    const salary: RuleInput = { ...base, id: "r2", title: "Salário", amountCents: 720000, type: "INCOME", budgetGroup: "GOALS", dayOfMonth: 5 };
    const drafts = projectRecurring({ competence: "2027-02", rules: [base, salary], existingRuleIds: new Set() });
    expect(drafts.length).toBe(2);
    const s = drafts.find((d) => d.title === "Salário")!;
    expect(s.status).toBe("PENDING");
    expect(s.incomeSource).toBe("FIXED_SALARY");
    expect(s.incideDizimo).toBe(true);
    expect(s.incideAlocacao).toBe(true);
    const r = drafts.find((d) => d.title === "Aluguel")!;
    expect(r.incideDizimo).toBe(false);
    expect(r.recurringRuleId).toBe("r1");
    expect(r.dueDate).toBe("2027-02-05");
  });

  it("não duplica e ignora regras inativas ou anuais", () => {
    const drafts = projectRecurring({
      competence: "2027-02",
      rules: [base, { ...base, id: "r3", active: false }, { ...base, id: "r4", frequency: "ANNUAL" }],
      existingRuleIds: new Set(["r1"]),
    });
    expect(drafts.length).toBe(0);
  });

  it("respeita incideDizimo = false no salário", () => {
    const salary: RuleInput = { ...base, id: "r2", type: "INCOME", incideDizimo: false };
    const [d] = projectRecurring({ competence: "2027-02", rules: [salary], existingRuleIds: new Set() });
    expect(d.incideDizimo).toBe(false);
  });
});

describe("planTitheSync (RN01)", () => {
  const incomes = [{ amountCents: 720000, incideDizimo: true, dueDate: "2027-02-05" }];

  it("cria o dízimo quando ainda não existe", () => {
    const plan = planTitheSync({ competence: "2027-02", incomes, existing: null });
    expect(plan.action).toBe("create");
    if (plan.action === "create") {
      expect(plan.draft.amountCents).toBe(72000);
      expect(plan.draft.budgetGroup).toBe("TITHE");
      expect(plan.draft.dueDate).toBe("2027-02-05");
    }
  });

  it("atualiza quando a receita muda e mantém quando já está certo", () => {
    expect(
      planTitheSync({ competence: "2027-02", incomes, existing: { id: "t", amountCents: 50000, isManualOverride: false } }),
    ).toEqual({ action: "update", id: "t", amountCents: 72000 });
    expect(
      planTitheSync({ competence: "2027-02", incomes, existing: { id: "t", amountCents: 72000, isManualOverride: false } }),
    ).toEqual({ action: "none" });
  });

  it("não mexe quando o usuário ajustou manualmente", () => {
    expect(
      planTitheSync({ competence: "2027-02", incomes, existing: { id: "t", amountCents: 1000, isManualOverride: true } }),
    ).toEqual({ action: "none" });
  });

  it("remove o dízimo automático quando não há mais receita com dízimo", () => {
    expect(
      planTitheSync({ competence: "2027-02", incomes: [], existing: { id: "t", amountCents: 72000, isManualOverride: false } }),
    ).toEqual({ action: "delete", id: "t" });
  });
});
