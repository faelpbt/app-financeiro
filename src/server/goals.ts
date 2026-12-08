"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { currentCompetence, todayBelem, toDbDate } from "@/lib/competence";
import { extraCashAvailableCents } from "@/lib/engines/budget-engine";
import { goalStatusFor } from "@/lib/engines/goal-engine";
import { formatBRL } from "@/lib/money";
import { requireUserId } from "@/server/auth";
import { applyGoalDelta, materializeGoalForecast } from "@/server/goals-core";
import { getMonthTransactions } from "@/server/month";
import type { ActionResult } from "@/server/transactions";

const refresh = () => revalidatePath("/", "layout");

const goalSchema = z.object({
  title: z.string().trim().min(1, "Informe o nome da meta.").max(60),
  targetCents: z.number().int().positive("Informe o valor-alvo."),
  currentCents: z.number().int().min(0),
  monthlyCents: z.number().int().min(0),
});
export type GoalInput = z.infer<typeof goalSchema>;

export async function createGoalAction(input: GoalInput): Promise<ActionResult> {
  const userId = await requireUserId();
  const parsed = goalSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  const d = parsed.data;
  await prisma.$transaction(async (db) => {
    const goal = await db.financialGoal.create({
      data: {
        userId,
        title: d.title,
        targetAmountCents: d.targetCents,
        currentAmountCents: d.currentCents,
        monthlyContributionCents: d.monthlyCents,
        status: goalStatusFor(d.currentCents, d.targetCents),
        isTargetAuto: false,
      },
    });
    await materializeGoalForecast(db, userId, goal.id);
  });
  refresh();
  return { ok: true };
}

export async function updateGoalAction(id: string, input: GoalInput): Promise<ActionResult> {
  const userId = await requireUserId();
  const parsed = goalSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  const d = parsed.data;
  const goal = await prisma.financialGoal.findFirst({ where: { id, userId } });
  if (!goal) return { ok: false, error: "Meta não encontrada." };
  if (goal.isSinkingFundGoal) return { ok: false, error: "Este fundo é gerido pela conta anual em Configurações." };

  await prisma.$transaction(async (db) => {
    await db.financialGoal.update({
      where: { id },
      data: {
        title: d.title,
        targetAmountCents: d.targetCents,
        currentAmountCents: d.currentCents,
        monthlyContributionCents: d.monthlyCents,
        status: goalStatusFor(d.currentCents, d.targetCents),
        // RN19: ao editar o valor-alvo manualmente, a meta deixa de ser recalculada sozinha.
        isTargetAuto: goal.isTargetAuto && d.targetCents === goal.targetAmountCents,
      },
    });
    // A previsão ainda pendente (vigente e futuras) acompanha o novo aporte planejado.
    const cur = currentCompetence();
    if (d.monthlyCents > 0) {
      await db.transaction.updateMany({
        where: { userId, goalId: id, status: "PENDING", amountCents: { gt: 0 }, competence: { gte: cur } },
        data: { amountCents: d.monthlyCents, title: `Aporte: ${d.title}` },
      });
      await materializeGoalForecast(db, userId, id);
    } else {
      await db.transaction.deleteMany({
        where: { userId, goalId: id, status: "PENDING", amountCents: { gt: 0 }, competence: { gte: cur } },
      });
    }
  });
  refresh();
  return { ok: true };
}

export async function deleteGoalAction(id: string): Promise<ActionResult> {
  const userId = await requireUserId();
  const goal = await prisma.financialGoal.findFirst({ where: { id, userId } });
  if (!goal) return { ok: false, error: "Meta não encontrada." };
  if (goal.isEmergencyFund) return { ok: false, error: "A Reserva de Emergência não pode ser excluída." };
  if (goal.isSinkingFundGoal) return { ok: false, error: "Este fundo é gerido pela conta anual em Configurações." };
  await prisma.$transaction(async (db) => {
    await db.transaction.deleteMany({ where: { userId, goalId: id, status: "PENDING" } });
    // Lançamentos já pagos ficam no histórico (goal_id vira NULL).
    await db.financialGoal.delete({ where: { id } });
  });
  refresh();
  return { ok: true };
}

const contributeSchema = z.object({
  goalId: z.string().uuid(),
  amountCents: z.number().int().positive("Informe o valor do aporte."),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  useExtraCash: z.boolean().default(false),
});
export type ContributeInput = z.infer<typeof contributeSchema>;

/** UC12 / RN05: aporte atômico — registra o lançamento na competência e soma ao saldo da meta. */
export async function contributeToGoalAction(input: ContributeInput): Promise<ActionResult> {
  const userId = await requireUserId();
  const parsed = contributeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  const d = parsed.data;
  const goal = await prisma.financialGoal.findFirst({ where: { id: d.goalId, userId } });
  if (!goal) return { ok: false, error: "Meta não encontrada." };
  const competence = d.date.slice(0, 7);

  let fundedBy: string | null = null;
  if (d.useExtraCash) {
    const month = await getMonthTransactions(userId, competence);
    const available = extraCashAvailableCents(month);
    if (d.amountCents > available) {
      return { ok: false, error: `Caixa extra insuficiente (disponível: ${formatBRL(Math.max(0, available))}).` };
    }
    const source = [...month]
      .filter((t) => t.type === "INCOME" && t.incomeSource === "EXTRA_INCOME" && t.status === "PAID")
      .sort((a, b) => b.dueDate.localeCompare(a.dueDate))[0];
    fundedBy = source?.id ?? null;
  }

  await prisma.$transaction(async (db) => {
    await db.transaction.create({
      data: {
        userId,
        goalId: goal.id,
        fundedByTransactionId: fundedBy,
        title: `Aporte: ${goal.title}`,
        amountCents: d.amountCents,
        type: "EXPENSE",
        budgetGroup: "GOALS",
        paymentMethod: "PIX",
        status: "PAID",
        competence,
        dueDate: toDbDate(d.date),
        incideDizimo: false,
        incideAlocacao: false,
      },
    });
    await applyGoalDelta(db, goal.id, d.amountCents);
  });
  refresh();
  return { ok: true };
}

const withdrawSchema = z.object({
  goalId: z.string().uuid(),
  amountCents: z.number().int().positive("Informe o valor do resgate."),
  reason: z.string().trim().max(40).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});
export type WithdrawInput = z.infer<typeof withdrawSchema>;

/**
 * UC20 / RN05: resgate atômico. Gravado como lançamento de valor negativo na meta (não é receita, não
 * gera dízimo nem alocação 50/30/20) e deduzido dos aportes na taxa de poupança. Bloqueia acima do saldo.
 */
export async function withdrawFromGoalAction(input: WithdrawInput): Promise<ActionResult> {
  const userId = await requireUserId();
  const parsed = withdrawSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  const d = parsed.data;
  const goal = await prisma.financialGoal.findFirst({ where: { id: d.goalId, userId } });
  if (!goal) return { ok: false, error: "Meta não encontrada." };
  if (d.amountCents > goal.currentAmountCents) {
    return { ok: false, error: `Saldo insuficiente na meta (saldo: ${formatBRL(goal.currentAmountCents)}).` };
  }
  const date = d.date ?? todayBelem();
  const title = `Resgate: ${goal.title}${d.reason ? ` — ${d.reason}` : ""}`.slice(0, 80);

  await prisma.$transaction(async (db) => {
    await db.transaction.create({
      data: {
        userId,
        goalId: goal.id,
        title,
        amountCents: -d.amountCents,
        type: "EXPENSE",
        budgetGroup: "GOALS",
        paymentMethod: "PIX",
        status: "PAID",
        competence: date.slice(0, 7),
        dueDate: toDbDate(date),
        incideDizimo: false,
        incideAlocacao: false,
      },
    });
    await applyGoalDelta(db, goal.id, -d.amountCents);
  });
  refresh();
  return { ok: true };
}
