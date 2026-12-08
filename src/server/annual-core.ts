import type { Prisma, Transaction } from "@prisma/client";
import { currentCompetence, toDbDate } from "@/lib/competence";
import { coveredByFund, isReferenceMonth, monthlyProvisionCents } from "@/lib/engines/sinking-engine";
import { dueDateFor } from "@/lib/engines/projection-engine";
import { applyGoalDelta } from "@/server/goals-core";

type Db = Prisma.TransactionClient;
type Rule = NonNullable<Awaited<ReturnType<Db["recurringRule"]["findFirst"]>>>;

/**
 * RN16: projeta, para uma regra ANUAL, a provisão de 1/12 (todo mês, aportada no fundo) e, no mês de
 * vencimento, o pagamento integral. Idempotente por regra + competência.
 */
async function projectAnnualRule(db: Db, userId: string, rule: Rule, competence: string) {
  if (!rule.active || rule.frequency !== "ANNUAL" || !rule.linkedGoalId) return;
  const dueDate = toDbDate(dueDateFor(competence, rule.dayOfMonth));

  const provisionExists = await db.transaction.count({
    where: { userId, recurringRuleId: rule.id, competence, goalId: rule.linkedGoalId, amountCents: { gt: 0 } },
  });
  if (provisionExists === 0) {
    await db.transaction.create({
      data: {
        userId,
        recurringRuleId: rule.id,
        goalId: rule.linkedGoalId,
        title: `Provisão: ${rule.title}`.slice(0, 80),
        amountCents: monthlyProvisionCents(rule.amountCents),
        type: "EXPENSE",
        budgetGroup: "NEEDS",
        paymentMethod: "PIX",
        status: "PENDING",
        competence,
        dueDate,
        incideDizimo: false,
        incideAlocacao: false,
      },
    });
  }

  if (isReferenceMonth(competence, rule.referenceMonth)) {
    const paymentExists = await db.transaction.count({
      where: { userId, recurringRuleId: rule.id, competence, goalId: null },
    });
    if (paymentExists === 0) {
      await db.transaction.create({
        data: {
          userId,
          recurringRuleId: rule.id,
          title: rule.title,
          amountCents: rule.amountCents,
          type: "EXPENSE",
          budgetGroup: rule.budgetGroup,
          paymentMethod: rule.paymentMethod,
          categoryId: rule.categoryId,
          status: "PENDING",
          competence,
          dueDate,
          incideDizimo: false,
          incideAlocacao: false,
        },
      });
    }
  }
}

/** Abertura da competência (vigente ou futura): projeta as regras anuais ativas. */
export async function projectAnnualRules(db: Db, userId: string, competence: string) {
  if (competence < currentCompetence()) return;
  const rules = await db.recurringRule.findMany({ where: { userId, active: true, frequency: "ANNUAL" } });
  for (const r of rules) await projectAnnualRule(db, userId, r, competence);
}

/** Regra anual recém-criada/reativada: projeta nas competências já abertas (da vigente em diante). */
export async function materializeAnnual(db: Db, userId: string, ruleId: string) {
  const rule = await db.recurringRule.findFirst({ where: { id: ruleId, userId } });
  if (!rule) return;
  const cur = currentCompetence();
  const rows = await db.transaction.findMany({
    where: { userId, competence: { gte: cur } },
    distinct: ["competence"],
    select: { competence: true },
  });
  const competences = Array.from(new Set([cur, ...rows.map((r) => r.competence)])).sort();
  for (const c of competences) await projectAnnualRule(db, userId, rule, c);
}

/** O lançamento é o pagamento de uma regra anual com fundo (e não a provisão nem o resgate)? */
async function annualRuleOfPayment(db: Db, tx: Pick<Transaction, "recurringRuleId" | "goalId" | "amountCents">) {
  if (!tx.recurringRuleId || tx.goalId || tx.amountCents <= 0) return null;
  const rule = await db.recurringRule.findUnique({ where: { id: tx.recurringRuleId } });
  return rule && rule.frequency === "ANNUAL" && rule.linkedGoalId ? rule : null;
}

/** Remove o resgate automático do fundo ligado ao pagamento (e devolve o saldo ao fundo). */
export async function removeAnnualWithdrawal(db: Db, tx: Transaction) {
  const rule = await annualRuleOfPayment(db, tx);
  if (!rule) return;
  const withdrawals = await db.transaction.findMany({
    where: { userId: tx.userId, recurringRuleId: rule.id, competence: tx.competence, goalId: rule.linkedGoalId, amountCents: { lt: 0 } },
  });
  for (const w of withdrawals) {
    await db.transaction.delete({ where: { id: w.id } });
    if (w.status === "PAID") await applyGoalDelta(db, rule.linkedGoalId!, -w.amountCents);
  }
}

/**
 * RN16: ao pagar a despesa anual, o fundo cobre o valor (até o saldo) por um resgate automático de
 * valor negativo no mesmo mês, para o pagamento não pesar duas vezes no orçamento. Ao desfazer o
 * pagamento, o resgate é desfeito.
 */
export async function settleAnnualPayment(db: Db, tx: Transaction, paid: boolean) {
  const rule = await annualRuleOfPayment(db, tx);
  if (!rule) return;
  if (!paid) return removeAnnualWithdrawal(db, tx);

  const fund = await db.financialGoal.findUnique({ where: { id: rule.linkedGoalId! } });
  if (!fund) return;
  const covered = coveredByFund(tx.amountCents, fund.currentAmountCents);
  if (covered <= 0) return;
  await db.transaction.create({
    data: {
      userId: tx.userId,
      goalId: fund.id,
      recurringRuleId: rule.id,
      title: `Resgate do fundo: ${rule.title}`.slice(0, 80),
      amountCents: -covered,
      type: "EXPENSE",
      budgetGroup: tx.budgetGroup,
      paymentMethod: "PIX",
      status: "PAID",
      competence: tx.competence,
      dueDate: tx.dueDate,
      incideDizimo: false,
      incideAlocacao: false,
    },
  });
  await applyGoalDelta(db, fund.id, -covered);
}

/** Transação gerada automaticamente por regra anual (provisão ou pagamento)? */
export async function isAnnualGenerated(db: Db, tx: Pick<Transaction, "recurringRuleId">) {
  if (!tx.recurringRuleId) return false;
  const rule = await db.recurringRule.findUnique({ where: { id: tx.recurringRuleId }, select: { frequency: true } });
  return rule?.frequency === "ANNUAL";
}
