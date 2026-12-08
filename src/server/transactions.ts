"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { toDbDate } from "@/lib/competence";
import { requireUserId } from "@/server/auth";
import { syncTithe } from "@/server/competence";
import { strictCeilingError } from "@/server/ceiling";
import { isAnnualGenerated, removeAnnualWithdrawal, settleAnnualPayment } from "@/server/annual-core";
import { applyDebtDelta } from "@/server/debts-core";
import { applyGoalDelta } from "@/server/goals-core";
import { netOfTithe } from "@/lib/engines/income-goal-engine";

const createSchema = z.object({
  type: z.enum(["INCOME", "EXPENSE"]),
  title: z.string().trim().min(1, "Informe um título.").max(80),
  amountCents: z.number().int().positive("Informe um valor maior que zero."),
  categoryId: z.string().uuid().nullable(),
  paymentMethod: z.enum(["PIX", "DEBIT", "CASH"]),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  paid: z.boolean(),
  incomeSource: z.enum(["FIXED_SALARY", "EXTRA_INCOME"]).optional(),
  incideDizimo: z.boolean().optional(),
  /** RN06: direciona parte do valor líquido da renda extra recebida para uma meta (aporte atômico). */
  directToGoal: z.object({ goalId: z.string().uuid(), amountCents: z.number().int().positive() }).optional(),
});

export type CreateTransactionInput = z.infer<typeof createSchema>;
export type ActionResult = { ok: true } | { ok: false; error: string };


function refresh() {
  revalidatePath("/", "layout");
}

export async function createTransactionAction(input: CreateTransactionInput): Promise<ActionResult> {
  const userId = await requireUserId();
  const parsed = createSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  const d = parsed.data;

  let budgetGroup: "NEEDS" | "LIFESTYLE" | "GOALS" = "NEEDS";
  if (d.categoryId) {
    const category = await prisma.category.findFirst({ where: { id: d.categoryId, userId } });
    if (!category) return { ok: false, error: "Categoria não encontrada." };
    if (category.defaultBudgetGroup !== "TITHE") budgetGroup = category.defaultBudgetGroup;
  }

  const isIncome = d.type === "INCOME";
  const source = isIncome ? (d.incomeSource ?? "EXTRA_INCOME") : null;
  const competence = d.dueDate.slice(0, 7);

  if (d.type === "EXPENSE") {
    const blocked = await strictCeilingError(userId, d.categoryId, competence, d.amountCents);
    if (blocked) return { ok: false, error: blocked };
  }

  let goalToFund: { id: string; title: string; amountCents: number } | null = null;
  if (d.directToGoal) {
    if (!(isIncome && source === "EXTRA_INCOME" && d.paid)) {
      return { ok: false, error: "Só é possível direcionar renda extra já recebida." };
    }
    const net = netOfTithe(d.amountCents, d.incideDizimo ?? true);
    if (d.directToGoal.amountCents > net) {
      return { ok: false, error: "O valor direcionado não pode passar do valor líquido da renda extra." };
    }
    const goal = await prisma.financialGoal.findFirst({ where: { id: d.directToGoal.goalId, userId } });
    if (!goal) return { ok: false, error: "Meta não encontrada." };
    goalToFund = { id: goal.id, title: goal.title, amountCents: d.directToGoal.amountCents };
  }

  await prisma.$transaction(async (db) => {
    const created = await db.transaction.create({
      data: {
        userId,
        title: d.title,
        amountCents: d.amountCents,
        type: d.type,
        budgetGroup: isIncome ? "GOALS" : budgetGroup,
        paymentMethod: d.paymentMethod,
        status: d.paid ? "PAID" : "PENDING",
        competence,
        dueDate: toDbDate(d.dueDate),
        categoryId: d.categoryId,
        incomeSource: source,
        // RN02: só o salário fixo entra na base do 50/30/20; renda extra vira caixa extra.
        incideDizimo: isIncome ? (d.incideDizimo ?? true) : false,
        incideAlocacao: source === "FIXED_SALARY",
      },
    });
    if (isIncome) await syncTithe(db, userId, competence);
    if (goalToFund) {
      await db.transaction.create({
        data: {
          userId,
          goalId: goalToFund.id,
          fundedByTransactionId: created.id,
          title: `Aporte: ${goalToFund.title}`,
          amountCents: goalToFund.amountCents,
          type: "EXPENSE",
          budgetGroup: "GOALS",
          paymentMethod: "PIX",
          status: "PAID",
          competence,
          dueDate: toDbDate(d.dueDate),
          incideDizimo: false,
          incideAlocacao: false,
        },
      });
      await applyGoalDelta(db, goalToFund.id, goalToFund.amountCents);
    }
  });

  refresh();
  return { ok: true };
}

export async function setPaidAction(id: string, paid: boolean): Promise<ActionResult> {
  const userId = await requireUserId();
  const tx = await prisma.transaction.findFirst({ where: { id, userId } });
  if (!tx) return { ok: false, error: "Lançamento não encontrado." };
  const next = paid ? "PAID" : "PENDING";
  await prisma.$transaction(async (db) => {
    await db.transaction.update({ where: { id }, data: { status: next } });
    // RN05: lançamento vinculado a meta atualiza o saldo da meta na mesma transação.
    if (tx.goalId && tx.status !== next) await applyGoalDelta(db, tx.goalId, paid ? tx.amountCents : -tx.amountCents);
    if (tx.debtId && tx.status !== next) await applyDebtDelta(db, tx.debtId, paid ? 1 : -1);
    if (tx.status !== next) await settleAnnualPayment(db, tx, paid);
  });
  refresh();
  return { ok: true };
}

export async function deleteTransactionAction(id: string): Promise<ActionResult> {
  const userId = await requireUserId();
  const tx = await prisma.transaction.findFirst({ where: { id, userId } });
  if (!tx) return { ok: false, error: "Lançamento não encontrado." };
  if (tx.budgetGroup === "TITHE") {
    return { ok: false, error: "O dízimo é automático: ajuste o valor em vez de excluir." };
  }

  if (tx.debtId && tx.status === "PENDING") {
    return { ok: false, error: "Parcela de dívida: use Quitar Parcela ou exclua a dívida." };
  }

  if (tx.status === "PENDING" && (await isAnnualGenerated(prisma, tx))) {
    return { ok: false, error: "Lançamento automático da conta anual: pause ou exclua a conta em Configurações." };
  }

  await prisma.$transaction(async (db) => {
    // Estornos ligados à compra saem junto, para não sobrar crédito sem origem na fatura.
    await db.transaction.deleteMany({ where: { userId, refundOfTransactionId: id } });
    if (tx.status === "PAID") await removeAnnualWithdrawal(db, tx);
    await db.transaction.delete({ where: { id } });
    if (tx.goalId && tx.status === "PAID") await applyGoalDelta(db, tx.goalId, -tx.amountCents);
    if (tx.debtId && tx.status === "PAID") await applyDebtDelta(db, tx.debtId, -1);
    if (tx.type === "INCOME") await syncTithe(db, userId, tx.competence);
  });
  refresh();
  return { ok: true };
}

/** RN01: ajuste manual do valor do dízimo; passa a valer isManualOverride e interrompe o recálculo. */
export async function setTitheAmountAction(id: string, amountCents: number): Promise<ActionResult> {
  const userId = await requireUserId();
  if (!Number.isInteger(amountCents) || amountCents < 0) return { ok: false, error: "Valor inválido." };
  const tx = await prisma.transaction.findFirst({ where: { id, userId, budgetGroup: "TITHE" } });
  if (!tx) return { ok: false, error: "Dízimo não encontrado." };
  await prisma.transaction.update({ where: { id }, data: { amountCents, isManualOverride: true } });
  refresh();
  return { ok: true };
}

/** Volta o dízimo ao cálculo automático. */
export async function resetTitheAutoAction(id: string): Promise<ActionResult> {
  const userId = await requireUserId();
  const tx = await prisma.transaction.findFirst({ where: { id, userId, budgetGroup: "TITHE" } });
  if (!tx) return { ok: false, error: "Dízimo não encontrado." };
  await prisma.$transaction(async (db) => {
    await db.transaction.update({ where: { id }, data: { isManualOverride: false } });
    await syncTithe(db, userId, tx.competence);
  });
  refresh();
  return { ok: true };
}

export async function updateTransactionAction(id: string, input: CreateTransactionInput): Promise<ActionResult> {
  const userId = await requireUserId();
  const parsed = createSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  const d = parsed.data;

  const current = await prisma.transaction.findFirst({ where: { id, userId } });
  if (!current) return { ok: false, error: "Lançamento não encontrado." };
  if (current.budgetGroup === "TITHE") return { ok: false, error: "Use \"Ajustar valor\" para alterar o dízimo." };
  if (current.type !== d.type) return { ok: false, error: "Não é possível trocar entre receita e despesa." };

  // Lançamento de meta: o saldo da meta só muda pelo botão de status; não se edita um aporte já pago.
  if (current.debtId) {
    return { ok: false, error: "Parcela de dívida: edite os dados pela tela de Dívidas." };
  }
  if (current.goalId) {
    if (current.status === "PAID") return { ok: false, error: "Desfaça o pagamento para editar este aporte." };
    if (d.paid) return { ok: false, error: "Para confirmar o aporte, use o botão de status do lançamento." };
  }

  // Lançamento no cartão: só título e categoria mudam (valor, data e parcelas seguem a fatura).
  if (current.paymentMethod === "CREDIT_CARD") {
    let group: "NEEDS" | "LIFESTYLE" | "GOALS" = current.budgetGroup;
    if (d.categoryId) {
      const category = await prisma.category.findFirst({ where: { id: d.categoryId, userId } });
      if (!category) return { ok: false, error: "Categoria não encontrada." };
      if (category.defaultBudgetGroup !== "TITHE") group = category.defaultBudgetGroup;
      if (d.categoryId !== current.categoryId) {
        const blocked = await strictCeilingError(userId, d.categoryId, current.competence, current.amountCents, id);
        if (blocked) return { ok: false, error: blocked };
      }
    }
    await prisma.transaction.update({
      where: { id },
      data: { title: d.title, categoryId: d.categoryId, budgetGroup: group, status: d.paid ? "PAID" : "PENDING" },
    });
    refresh();
    return { ok: true };
  }

  let budgetGroup: "NEEDS" | "LIFESTYLE" | "GOALS" = current.budgetGroup;
  if (d.type === "EXPENSE") {
    if (d.categoryId) {
      const category = await prisma.category.findFirst({ where: { id: d.categoryId, userId } });
      if (!category) return { ok: false, error: "Categoria não encontrada." };
      if (category.defaultBudgetGroup !== "TITHE") budgetGroup = category.defaultBudgetGroup;
    }
    const blocked = await strictCeilingError(userId, d.categoryId, d.dueDate.slice(0, 7), d.amountCents, id);
    if (blocked) return { ok: false, error: blocked };
  }

  const isIncome = d.type === "INCOME";
  const source = isIncome ? (d.incomeSource ?? current.incomeSource ?? "EXTRA_INCOME") : null;
  const competence = d.dueDate.slice(0, 7);

  await prisma.$transaction(async (db) => {
    await db.transaction.update({
      where: { id },
      data: {
        title: d.title,
        amountCents: d.amountCents,
        budgetGroup: isIncome ? "GOALS" : budgetGroup,
        paymentMethod: d.paymentMethod,
        status: d.paid ? "PAID" : "PENDING",
        competence,
        dueDate: toDbDate(d.dueDate),
        categoryId: isIncome ? null : d.categoryId,
        incomeSource: source,
        incideDizimo: isIncome ? (d.incideDizimo ?? current.incideDizimo) : false,
        incideAlocacao: source === "FIXED_SALARY",
      },
    });
    if (isIncome) {
      await syncTithe(db, userId, competence);
      if (current.competence !== competence) await syncTithe(db, userId, current.competence);
    }
  });
  refresh();
  return { ok: true };
}
