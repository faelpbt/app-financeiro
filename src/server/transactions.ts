"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { checkCategoryCeiling } from "@/lib/engines/budget-engine";
import { formatBRL } from "@/lib/money";
import { toDbDate } from "@/lib/competence";
import { requireUserId } from "@/server/auth";
import { syncTithe } from "@/server/competence";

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
});

export type CreateTransactionInput = z.infer<typeof createSchema>;
export type ActionResult = { ok: true } | { ok: false; error: string };


/** RN09: bloqueia despesa que estoure o teto de uma categoria marcada como rígida. */
async function strictCeilingError(
  userId: string,
  categoryId: string | null,
  competence: string,
  amountCents: number,
  excludeId?: string,
): Promise<string | null> {
  if (!categoryId) return null;
  const category = await prisma.category.findFirst({ where: { id: categoryId, userId } });
  if (!category || !category.strictLimit || category.monthlyLimitCents === null) return null;
  const agg = await prisma.transaction.aggregate({
    where: { userId, competence, categoryId, type: "EXPENSE", ...(excludeId ? { id: { not: excludeId } } : {}) },
    _sum: { amountCents: true },
  });
  const check = checkCategoryCeiling({
    limitCents: category.monthlyLimitCents,
    spentCents: agg._sum.amountCents ?? 0,
    newCents: amountCents,
  });
  return check.exceeds
    ? `Teto rígido de ${category.name} excedido (${formatBRL(category.monthlyLimitCents)} por mês). Ajuste o teto em Configurações para lançar.`
    : null;
}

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

  await prisma.$transaction(async (db) => {
    await db.transaction.create({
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
  });

  refresh();
  return { ok: true };
}

export async function setPaidAction(id: string, paid: boolean): Promise<ActionResult> {
  const userId = await requireUserId();
  const tx = await prisma.transaction.findFirst({ where: { id, userId } });
  if (!tx) return { ok: false, error: "Lançamento não encontrado." };
  await prisma.transaction.update({ where: { id }, data: { status: paid ? "PAID" : "PENDING" } });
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

  await prisma.$transaction(async (db) => {
    await db.transaction.delete({ where: { id } });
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
