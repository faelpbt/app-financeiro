"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { currentCompetence, isValidCompetence, todayBelem, toDbDate } from "@/lib/competence";
import { debtStatusFor, derivedInstallments, installmentAmountFor } from "@/lib/engines/debt-engine";
import { requireUserId } from "@/server/auth";
import { applyDebtDelta, installmentTitle, materializeDebt } from "@/server/debts-core";
import type { ActionResult } from "@/server/transactions";

const refresh = () => revalidatePath("/", "layout");

const debtSchema = z
  .object({
    creditor: z.string().trim().min(1, "Informe o credor.").max(60),
    totalCents: z.number().int().positive("Informe o valor total."),
    installmentCents: z.number().int().positive("Informe o valor da parcela."),
    paidInstallments: z.number().int().min(0),
    dueDay: z.number().int().min(1, "Dia de vencimento inválido.").max(31, "Dia de vencimento inválido."),
    startCompetence: z.string().refine(isValidCompetence, "Mês de início inválido."),
  })
  .refine((d) => d.installmentCents <= d.totalCents, {
    message: "A parcela não pode ser maior que o valor total.",
    path: ["installmentCents"],
  })
  .refine((d) => derivedInstallments(d.totalCents, d.installmentCents, 0) <= 360, {
    message: "Parcelas demais (máx. 360).",
    path: ["installmentCents"],
  });
export type DebtInput = z.infer<typeof debtSchema>;

const cleanTitle = (creditor: string, n: number, total: number) => installmentTitle(creditor, n, total);

export async function createDebtAction(input: DebtInput): Promise<ActionResult> {
  const userId = await requireUserId();
  const parsed = debtSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  const d = parsed.data;
  const totalInstallments = derivedInstallments(d.totalCents, d.installmentCents, d.paidInstallments);
  await prisma.$transaction(async (db) => {
    const debt = await db.debt.create({
      data: {
        userId,
        creditor: d.creditor,
        totalAmountCents: d.totalCents,
        installmentAmountCents: d.installmentCents,
        totalInstallments,
        paidInstallments: d.paidInstallments,
        dueDay: d.dueDay,
        startCompetence: d.startCompetence,
        status: debtStatusFor(d.paidInstallments, totalInstallments),
      },
    });
    await materializeDebt(db, userId, debt.id);
  });
  refresh();
  return { ok: true };
}

export async function updateDebtAction(id: string, input: DebtInput): Promise<ActionResult> {
  const userId = await requireUserId();
  const parsed = debtSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  const d = parsed.data;
  const debt = await prisma.debt.findFirst({ where: { id, userId } });
  if (!debt) return { ok: false, error: "Dívida não encontrada." };
  const totalInstallments = derivedInstallments(d.totalCents, d.installmentCents, d.paidInstallments);

  await prisma.$transaction(async (db) => {
    await db.debt.update({
      where: { id },
      data: {
        creditor: d.creditor,
        totalAmountCents: d.totalCents,
        installmentAmountCents: d.installmentCents,
        totalInstallments,
        paidInstallments: d.paidInstallments,
        dueDay: d.dueDay,
        startCompetence: d.startCompetence,
        status: debtStatusFor(d.paidInstallments, totalInstallments),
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
          title: cleanTitle(debt.creditor, n, debt.totalInstallments),
          amountCents: installmentAmountFor(debt, n),
          type: "EXPENSE",
          budgetGroup: "NEEDS",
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
