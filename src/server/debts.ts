"use server";

import type { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { currentCompetence, todayBelem, toDbDate } from "@/lib/competence";
import { availableLimit, invoiceCompetence } from "@/lib/engines/card-engine";
import { debtStatusFor, installmentAmountFor } from "@/lib/engines/debt-engine";
import { formatBRL } from "@/lib/money";
import { requireUserId } from "@/server/auth";
import { applyDebtDelta, debtBudgetGroup, installmentTitle, materializeDebt } from "@/server/debts-core";
import type { ActionResult } from "@/server/transactions";

const refresh = () => revalidatePath("/", "layout");
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida.");

/**
 * Dívida = valor da parcela × quantidade de parcelas (o total é sempre o produto dos dois, com juros inclusos).
 * Boleto e PIX informam o 1º vencimento; no cartão, a fatura da 1ª parcela vem da data da compra e do
 * fechamento do cartão (RN04).
 */
const debtSchema = z
  .object({
    creditor: z.string().trim().min(1, "Informe o credor.").max(60),
    paymentMethod: z.enum(["BOLETO", "PIX", "CREDIT_CARD"]).default("BOLETO"),
    installmentCents: z.number().int().positive("Informe o valor da parcela."),
    totalInstallments: z.number().int().min(1, "Informe a quantidade de parcelas.").max(360, "Parcelas demais (máx. 360)."),
    paidInstallments: z.number().int().min(0),
    /** 1º vencimento (boleto e PIX). */
    firstDueDate: isoDate.nullable().default(null),
    /** Data da compra no cartão: define a fatura da 1ª parcela. Em branco na edição = mantém. */
    purchaseDate: isoDate.nullable().default(null),
    cardId: z.string().uuid().nullable().default(null),
    /** Categoria da compra (lazer, mercado, equipamentos...): vai para as parcelas e para o painel. */
    categoryId: z.string().uuid().nullable().default(null),
    /** Entrada paga em dinheiro (só no cartão). O total da dívida é apenas o que foi parcelado. */
    downPaymentCents: z.number().int().min(0).default(0),
  })
  .refine((d) => d.paidInstallments <= d.totalInstallments, {
    message: "As parcelas já pagas não podem passar do total.",
    path: ["paidInstallments"],
  })
  .refine((d) => d.paymentMethod === "CREDIT_CARD" || d.firstDueDate !== null, {
    message: "Informe a data do primeiro vencimento.",
    path: ["firstDueDate"],
  })
  .refine((d) => d.paymentMethod !== "CREDIT_CARD" || d.cardId !== null, {
    message: "Selecione o cartão.",
    path: ["cardId"],
  });
export type DebtInput = z.input<typeof debtSchema>;
type Parsed = z.infer<typeof debtSchema>;

interface Resolved {
  startCompetence: string;
  dueDay: number;
  totalCents: number;
}

/**
 * Valida o cartão (quando houver), descobre competência de início e dia de vencimento e confere se o que
 * falta parcelar cabe no limite disponível. `existing` é a dívida em edição: suas parcelas pendentes
 * não contam contra o limite e, sem data da compra, ela mantém a fatura de início.
 */
async function resolveDebt(
  userId: string,
  d: Parsed,
  existing?: { id: string; startCompetence: string; dueDay: number },
): Promise<{ error: string } | Resolved> {
  const totalCents = d.installmentCents * d.totalInstallments;
  if (d.categoryId) {
    const cat = await prisma.category.findFirst({ where: { id: d.categoryId, userId }, select: { id: true } });
    if (!cat) return { error: "Categoria não encontrada." };
  }
  if (d.paymentMethod !== "CREDIT_CARD") {
    const due = d.firstDueDate as string;
    return { startCompetence: due.slice(0, 7), dueDay: Number(due.slice(8, 10)), totalCents };
  }
  const card = await prisma.creditCard.findFirst({ where: { id: d.cardId as string, userId, active: true } });
  if (!card) return { error: "Cartão não encontrado ou desativado." };
  let startCompetence = existing?.startCompetence;
  if (d.purchaseDate) startCompetence = invoiceCompetence(d.purchaseDate, card.closingDay);
  if (!startCompetence) return { error: "Informe a data da compra." };
  const unpaid = await prisma.transaction.aggregate({
    where: { userId, cardId: card.id, status: "PENDING", ...(existing ? { NOT: { debtId: existing.id } } : {}) },
    _sum: { amountCents: true },
  });
  const available = availableLimit({ limitCents: card.limitCents, unpaidCents: unpaid._sum.amountCents ?? 0 });
  const toFinance = (d.totalInstallments - d.paidInstallments) * d.installmentCents;
  if (toFinance > available) {
    return {
      error: `Limite insuficiente no cartão ${card.name}: faltam parcelar ${formatBRL(toFinance)} e restam ${formatBRL(Math.max(0, available))} disponíveis.`,
    };
  }
  return { startCompetence, dueDay: existing?.dueDay ?? 1, totalCents };
}

const cleanTitle = (creditor: string, n: number, total: number) => installmentTitle(creditor, n, total);

type Db = Prisma.TransactionClient;

async function createDebtRow(db: Db, userId: string, d: Parsed, r: Resolved) {
  const isCard = d.paymentMethod === "CREDIT_CARD";
  const debt = await db.debt.create({
    data: {
      userId,
      creditor: d.creditor,
      totalAmountCents: r.totalCents,
      installmentAmountCents: d.installmentCents,
      totalInstallments: d.totalInstallments,
      paidInstallments: d.paidInstallments,
      dueDay: r.dueDay,
      startCompetence: r.startCompetence,
      status: debtStatusFor(d.paidInstallments, d.totalInstallments),
      paymentMethod: d.paymentMethod,
      cardId: isCard ? d.cardId : null,
      downPaymentCents: isCard ? d.downPaymentCents : 0,
      categoryId: d.categoryId,
    },
  });
  await materializeDebt(db, userId, debt.id);
  // Entrada em dinheiro: sai do bolso hoje, então entra no extrato como despesa paga.
  if (isCard && d.downPaymentCents > 0) {
    await db.transaction.create({
      data: {
        userId,
        title: `Entrada: ${d.creditor}`.slice(0, 80),
        amountCents: d.downPaymentCents,
        categoryId: d.categoryId,
        type: "EXPENSE",
        budgetGroup: await debtBudgetGroup(db, userId, d.categoryId),
        paymentMethod: "CASH",
        status: "PAID",
        competence: currentCompetence(),
        dueDate: toDbDate(todayBelem()),
        incideDizimo: false,
        incideAlocacao: false,
      },
    });
  }
}

/** Cria uma ou mais dívidas de uma vez (compra dividida em mais de um cartão: uma dívida por cartão). */
export async function createDebtsAction(inputs: DebtInput[]): Promise<ActionResult> {
  const userId = await requireUserId();
  if (inputs.length === 0) return { ok: false, error: "Nada para cadastrar." };
  const list: Parsed[] = [];
  for (const i of inputs) {
    const p = debtSchema.safeParse(i);
    if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Dados inválidos." };
    list.push(p.data);
  }
  const cardIds = list.filter((d) => d.paymentMethod === "CREDIT_CARD").map((d) => d.cardId);
  if (new Set(cardIds).size !== cardIds.length) return { ok: false, error: "Escolha um cartão diferente em cada linha." };
  const resolved: Resolved[] = [];
  for (const d of list) {
    const r = await resolveDebt(userId, d);
    if ("error" in r) return { ok: false, error: r.error };
    resolved.push(r);
  }
  await prisma.$transaction(async (db) => {
    for (const [i, d] of list.entries()) await createDebtRow(db, userId, d, resolved[i]);
  });
  refresh();
  return { ok: true };
}

export async function createDebtAction(input: DebtInput): Promise<ActionResult> {
  return createDebtsAction([input]);
}

export async function updateDebtAction(id: string, input: DebtInput): Promise<ActionResult> {
  const userId = await requireUserId();
  const parsed = debtSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  const d = parsed.data;
  const debt = await prisma.debt.findFirst({ where: { id, userId } });
  if (!debt) return { ok: false, error: "Dívida não encontrada." };
  const r = await resolveDebt(userId, d, debt);
  if ("error" in r) return { ok: false, error: r.error };
  const isCard = d.paymentMethod === "CREDIT_CARD";

  await prisma.$transaction(async (db) => {
    await db.debt.update({
      where: { id },
      data: {
        creditor: d.creditor,
        totalAmountCents: r.totalCents,
        installmentAmountCents: d.installmentCents,
        totalInstallments: d.totalInstallments,
        paidInstallments: d.paidInstallments,
        dueDay: r.dueDay,
        startCompetence: r.startCompetence,
        status: debtStatusFor(d.paidInstallments, d.totalInstallments),
        paymentMethod: d.paymentMethod,
        cardId: isCard ? d.cardId : null,
        downPaymentCents: isCard ? d.downPaymentCents : 0,
        categoryId: d.categoryId,
      },
    });
    // Parcelas ainda pendentes são refeitas com os novos dados; as pagas ficam no histórico.
    await db.transaction.deleteMany({ where: { userId, debtId: id, status: "PENDING" } });
    await materializeDebt(db, userId, id);
  });
  refresh();
  return { ok: true };
}

export async function deleteDebtAction(id: string): Promise<ActionResult> {
  const userId = await requireUserId();
  const debt = await prisma.debt.findFirst({ where: { id, userId } });
  if (!debt) return { ok: false, error: "Dívida não encontrada." };
  await prisma.$transaction(async (db) => {
    await db.transaction.deleteMany({ where: { userId, debtId: id, status: "PENDING" } });
    // Parcelas já pagas permanecem no extrato (debt_id vira NULL).
    await db.debt.delete({ where: { id } });
  });
  refresh();
  return { ok: true };
}

/**
 * UC14 / RN05: "Quitar Parcela". Marca como paga a próxima parcela pendente (a projetada mais antiga)
 * e incrementa o contador; se não houver parcela projetada, lança a próxima parcela na competência vigente.
 * Ao pagar a última parcela a dívida vira Quitada.
 */
export async function payNextInstallmentAction(debtId: string): Promise<ActionResult> {
  const userId = await requireUserId();
  const debt = await prisma.debt.findFirst({ where: { id: debtId, userId } });
  if (!debt) return { ok: false, error: "Dívida não encontrada." };
  if (debt.status === "PAID") return { ok: false, error: "Esta dívida já está quitada." };

  await prisma.$transaction(async (db) => {
    const pending = await db.transaction.findFirst({
      where: { userId, debtId, status: "PENDING" },
      orderBy: [{ competence: "asc" }, { dueDate: "asc" }],
    });
    if (pending) {
      await db.transaction.update({ where: { id: pending.id }, data: { status: "PAID" } });
    } else {
      const competence = currentCompetence();
      const n = debt.paidInstallments + 1;
      await db.transaction.create({
        data: {
          userId,
          debtId,
          categoryId: debt.categoryId,
          title: cleanTitle(debt.creditor, n, debt.totalInstallments),
          amountCents: installmentAmountFor(debt, n),
          type: "EXPENSE",
          budgetGroup: await debtBudgetGroup(db, userId, debt.categoryId),
          paymentMethod: "PIX",
          status: "PAID",
          competence,
          dueDate: toDbDate(todayBelem()),
          incideDizimo: false,
          incideAlocacao: false,
        },
      });
    }
    await applyDebtDelta(db, debtId, 1);
  });
  refresh();
  return { ok: true };
}
