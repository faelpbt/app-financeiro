import { prisma } from "@/lib/db";
import { checkCategoryCeiling } from "@/lib/engines/budget-engine";
import { formatBRL } from "@/lib/money";

/** RN09: bloqueia despesa que estoure o teto de uma categoria marcada como rígida. */
export async function strictCeilingError(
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

