import { CategoriesManager } from "@/components/settings/categories-manager";
import { RulesManager } from "@/components/settings/rules-manager";
import { VacationCard } from "@/components/settings/vacation-card";
import { SettingsForm } from "@/components/settings/settings-form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { prisma } from "@/lib/db";
import Link from "next/link";
import { formatBRL } from "@/lib/money";
import { requireUserId } from "@/server/auth";
import { getCategories } from "@/server/month";

export default async function ConfiguracoesPage() {
  const userId = await requireUserId();
  const [settings, categories, rules, salaryRule, incomeGoal] = await Promise.all([
    prisma.userSettings.findUnique({ where: { userId } }),
    getCategories(userId),
    prisma.recurringRule.findMany({
      where: { userId },
      orderBy: [{ frequency: "asc" }, { type: "asc" }, { dayOfMonth: "asc" }],
      include: { linkedGoal: { select: { currentAmountCents: true } } },
    }),
    prisma.recurringRule.findFirst({
      where: { userId, active: true, type: "INCOME", frequency: "MONTHLY" },
      select: { amountCents: true },
    }),
    prisma.extraIncomeGoal.findFirst({ where: { userId, active: true }, orderBy: { createdAt: "asc" } }),
  ]);
  if (!settings) return null;

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">Configurações</h1>

      <Card>
        <CardHeader><CardTitle>Contas fixas e salário</CardTitle></CardHeader>
        <CardContent>
          <RulesManager
            rules={rules.map((r) => ({
              id: r.id,
              title: r.title,
              amountCents: r.amountCents,
              type: r.type,
              budgetGroup: r.budgetGroup,
              paymentMethod: r.paymentMethod,
              categoryId: r.categoryId,
              dayOfMonth: r.dayOfMonth,
              active: r.active,
              incideDizimo: r.incideDizimo,
              frequency: r.frequency,
              referenceMonth: r.referenceMonth,
              fundCents: r.linkedGoal?.currentAmountCents ?? 0,
            }))}
            categories={categories}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Férias e 13º</CardTitle></CardHeader>
        <CardContent><VacationCard salaryCents={salaryRule?.amountCents ?? null} /></CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Meta de renda extra</CardTitle></CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="text-muted-foreground">
            {incomeGoal
              ? incomeGoal.targetMode === "FIXED_AMOUNT"
                ? `Meta: ${formatBRL(incomeGoal.targetAmountCents ?? 0)} por mês`
                : `Meta: ${Number(incomeGoal.targetPercentage ?? 0).toString().replace(".", ",")}% do salário por mês`
              : "Nenhuma meta de renda extra definida."}
          </span>
          <Link href="/metas#renda-extra" className="text-primary hover:underline">
            {incomeGoal ? "Ver progresso e ajustar" : "Definir meta"}
          </Link>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Categorias e tetos</CardTitle></CardHeader>
        <CardContent><CategoriesManager categories={categories} /></CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Parâmetros</CardTitle></CardHeader>
        <CardContent>
          <SettingsForm
            minSafetyMarginCents={settings.minSafetyMarginCents}
            minEmergencyMonths={settings.minEmergencyMonths}
            maxInstallmentCommitmentPct={settings.maxInstallmentCommitmentPct}
          />
        </CardContent>
      </Card>
    </div>
  );
}
