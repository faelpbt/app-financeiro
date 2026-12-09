"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { todayBelem, toDbDate } from "@/lib/competence";
import { buildCardPurchase, invoiceCompetence } from "@/lib/engines/card-engine";
import { requireUserId } from "@/server/auth";
import { applyDebtDelta } from "@/server/debts-core";
import { strictCeilingError } from "@/server/ceiling";
import type { ActionResult } from "@/server/transactions";

const refresh = () => revalidatePath("/", "layout");

// ---------------------------------------------------------------- cartões

const cardSchema = z.object({
  name: z.string().trim().min(1, "Informe o nome do cartão.").max(40),
  limitCents: z.number().int().positive("Informe o limite do cartão."),
  closingDay: z.number().int().min(1).max(31),
  dueDay: z.number().int().min(1).max(31),
});
export type CardInput = z.infer<typeof cardSchema>;

export async function createCardAction(input: CardInput): Promise<ActionResult> {
  const userId = await requireUserId();
  const parsed = cardSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  await prisma.creditCard.create({ data: { userId, ...parsed.data } });
  refresh();
  return { ok: true };
}

export async function updateCardAction(id: string, input: CardInput): Promise<ActionResult> {
  const userId = await requireUserId();
  const parsed = cardSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  const card = await prisma.creditCard.findFirst({ where: { id, userId } });
  if (!card) return { ok: false, error: "Cartão não encontrado." };
  // Lançamentos já existentes mantêm a competência em que foram gerados.
  await prisma.creditCard.update({ where: { id }, data: parsed.data });
  refresh();
  return { ok: true };
}

export async function setCardActiveAction(id: string, active: boolean): Promise<ActionResult> {
  const userId = await requireUserId();
  const card = await prisma.creditCard.findFirst({ where: { id, userId } });
  if (!card) return { ok: false, error: "Cartão não encontrado." };
  await prisma.creditCard.update({ where: { id }, data: { active } });
  refresh();
  return { ok: true };
}

export async function deleteCardAction(id: string): Promise<ActionResult> {
  const userId = await requireUserId();
  const card = await prisma.creditCard.findFirst({ where: { id, userId } });
  if (!card) return { ok: false, error: "Cartão não encontrado." };
  const used = await prisma.transaction.count({ where: { userId, cardId: id } });
  if (used > 0) return { ok: false, error: "Este cartão tem lançamentos. Desative-o para preservar o histórico." };
  await prisma.creditCard.delete({ where: { id } });
  refresh();
  return { ok: true };
}

// ---------------------------------------------------------------- compras

const purchaseSchema = z.object({
  cardId: z.string().uuid(),
  title: z.string().trim().min(1, "Informe um título.").max(80),
  categoryId: z.string().uuid().nullable(),
  purchaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  installments: z.number().int().min(1).max(60),
  /** TOTAL: o valor é o total da compra. INSTALLMENT: o valor é o de cada parcela (compra com juros). */
  amountMode: z.enum(["TOTAL", "INSTALLMENT"]),
  amountCents: z.number().int().positive("Informe o valor."),
  paid: z.boolean().default(false),
});
export type CardPurchaseInput = z.infer<typeof purchaseSchema>;

export async function createCardPurchaseAction(input: CardPurchaseInput): Promise<ActionResult> {
  const userId = await requireUserId();
  const parsed = purchaseSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  const d = parsed.data;

  const card = await prisma.creditCard.findFirst({ where: { id: d.cardId, userId, active: true } });
  if (!card) return { ok: false, error: "Cartão não encontrado ou desativado." };

  let budgetGroup: "NEEDS" | "LIFESTYLE" | "GOALS" = "NEEDS";
  if (d.categoryId) {
    const category = await prisma.category.findFirst({ where: { id: d.categoryId, userId } });
    if (!category) return { ok: false, error: "Categoria não encontrada." };
    if (category.defaultBudgetGroup !== "TITHE") budgetGroup = category.defaultBudgetGroup;
  }

  const drafts = buildCardPurchase({
    title: d.title,
    purchaseDate: d.purchaseDate,
    closingDay: card.closingDay,
    cardId: card.id,
    categoryId: d.categoryId,
    budgetGroup,
    installments: d.installments,
    ...(d.amountMode === "TOTAL" ? { totalCents: d.amountCents } : { installmentCents: d.amountCents }),
  });

  // RN09: o teto rígido avalia o valor da parcela na competência de cada parcela.
  for (const draft of drafts) {
    const blocked = await strictCeilingError(userId, d.categoryId, draft.competence, draft.amountCents);
    if (blocked) return { ok: false, error: blocked };
  }

  const groupId = drafts.length > 1 ? randomUUID() : null;
  await prisma.transaction.createMany({
    data: drafts.map((x) => ({
      userId,
      cardId: x.cardId,
      categoryId: x.categoryId,
      title: x.title,
      amountCents: x.amountCents,
      type: "EXPENSE" as const,
      budgetGroup: x.budgetGroup,
      paymentMethod: "CREDIT_CARD" as const,
      competence: x.competence,
      endCompetence: x.endCompetence,
      dueDate: toDbDate(x.dueDate),
      status: d.paid && x.installmentCurrent === null ? ("PAID" as const) : ("PENDING" as const),
      incideDizimo: false,
      incideAlocacao: false,
      installmentGroupId: groupId,
      installmentCurrent: x.installmentCurrent,
      installmentTotal: x.installmentTotal,
    })),
  });
  refresh();
  return { ok: true };
}

// ---------------------------------------------------------------- estorno (RN03)

/**
 * O estorno é um lançamento de despesa de valor NEGATIVO no mesmo cartão, categoria e grupo da compra
 * original, ligado a ela por refundOfTransactionId. Assim ele abate a fatura, recompõe o limite e reduz
 * o consumo da categoria, sem entrar na Receita Total, sem dízimo e sem alocação, e o histórico da
 * compra original permanece.
 */
export async function refundCardPurchaseAction(originalId: string, amountCents: number): Promise<ActionResult> {
  const userId = await requireUserId();
  if (!Number.isInteger(amountCents) || amountCents <= 0) return { ok: false, error: "Informe o valor do estorno." };

  const original = await prisma.transaction.findFirst({
    where: { id: originalId, userId, paymentMethod: "CREDIT_CARD", type: "EXPENSE", amountCents: { gt: 0 } },
    include: { card: true },
  });
  if (!original || !original.card) return { ok: false, error: "Compra no cartão não encontrada." };

  const already = await prisma.transaction.aggregate({
    where: { userId, refundOfTransactionId: originalId },
    _sum: { amountCents: true },
  });
  const refundedCents = -(already._sum.amountCents ?? 0);
  if (refundedCents + amountCents > original.amountCents) {
    return { ok: false, error: "O estorno não pode ser maior que o valor da compra." };
  }

  const today = todayBelem();
  await prisma.transaction.create({
    data: {
      userId,
      cardId: original.cardId,
      categoryId: original.categoryId,
      refundOfTransactionId: original.id,
      title: `Estorno: ${original.title}`,
      amountCents: -amountCents,
      type: "EXPENSE",
      budgetGroup: original.budgetGroup,
      paymentMethod: "CREDIT_CARD",
      competence: invoiceCompetence(today, original.card.closingDay),
      dueDate: toDbDate(today),
      status: "PENDING",
      incideDizimo: false,
      incideAlocacao: false,
    },
  });
  refresh();
  return { ok: true };
}

// ---------------------------------------------------------------- fatura (UC08/UC10)

/** Marca (ou desfaz) o pagamento de todos os lançamentos do cartão na competência. Libera/recompõe o limite. */
export async function setInvoicePaidAction(cardId: string, competence: string, paid: boolean): Promise<ActionResult> {
  const userId = await requireUserId();
  if (!/^\d{4}-\d{2}$/.test(competence)) return { ok: false, error: "Competência inválida." };
  const card = await prisma.creditCard.findFirst({ where: { id: cardId, userId } });
  if (!card) return { ok: false, error: "Cartão não encontrado." };
  await prisma.$transaction(async (db) => {
    // RN05: parcelas de dívidas na fatura mudam o contador de parcelas pagas junto com o status.
    const changing = await db.transaction.findMany({
      where: { userId, cardId, competence, debtId: { not: null }, status: paid ? "PENDING" : "PAID" },
      select: { debtId: true },
    });
    await db.transaction.updateMany({
      where: { userId, cardId, competence },
      data: { status: paid ? "PAID" : "PENDING" },
    });
    for (const t of changing) await applyDebtDelta(db, t.debtId as string, paid ? 1 : -1);
  });
  refresh();
  return { ok: true };
}

/** Exclui as parcelas ainda não pagas do mesmo parcelamento (as pagas ficam no histórico). */
export async function deleteInstallmentsAction(id: string): Promise<ActionResult> {
  const userId = await requireUserId();
  const tx = await prisma.transaction.findFirst({ where: { id, userId } });
  if (!tx || !tx.installmentGroupId) return { ok: false, error: "Parcelamento não encontrado." };
  const parcels = await prisma.transaction.findMany({
    where: { userId, installmentGroupId: tx.installmentGroupId, status: "PENDING" },
    select: { id: true },
  });
  const ids = parcels.map((p) => p.id);
  await prisma.$transaction([
    prisma.transaction.deleteMany({ where: { userId, refundOfTransactionId: { in: ids } } }),
    prisma.transaction.deleteMany({ where: { userId, id: { in: ids } } }),
  ]);
  refresh();
  return { ok: true };
}
