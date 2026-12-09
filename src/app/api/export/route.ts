import { prisma } from "@/lib/db";
import { exportFileName } from "@/lib/account";
import { todayBelem } from "@/lib/competence";
import { requireUserId } from "@/server/auth";

export const dynamic = "force-dynamic";

/** RF14 / LGPD: exporta todos os dados do próprio usuário em JSON (valores em centavos, datas ISO). */
export async function GET() {
  const userId = await requireUserId();
  const where = { userId };
  const [settings, categories, cards, rules, goals, debts, extraIncomeGoals, transactions] = await Promise.all([
    prisma.userSettings.findUnique({ where }),
    prisma.category.findMany({ where }),
    prisma.creditCard.findMany({ where }),
    prisma.recurringRule.findMany({ where }),
    prisma.financialGoal.findMany({ where }),
    prisma.debt.findMany({ where }),
    prisma.extraIncomeGoal.findMany({ where }),
    prisma.transaction.findMany({ where, orderBy: { dueDate: "asc" } }),
  ]);

  const body = JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      note: "Valores monetários em centavos (inteiros). Datas em AAAA-MM-DD ou ISO 8601.",
      settings,
      categories,
      creditCards: cards,
      recurringRules: rules,
      financialGoals: goals,
      debts,
      extraIncomeGoals,
      transactions,
    },
    null,
    2,
  );
  return new Response(body, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${exportFileName(todayBelem())}"`,
      "Cache-Control": "no-store",
    },
  });
}
