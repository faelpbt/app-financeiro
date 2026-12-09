"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Briefcase, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmDialog, Modal } from "@/components/ui/modal";
import { PERIOD_LABEL, type PeriodView } from "@/lib/engines/income-goal-engine";
import { formatBRL, parseBRLToCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import { removeExtraIncomeGoalAction, saveExtraIncomeGoalAction } from "@/server/extra-income";

export interface ExtraIncomeGoalView {
  mode: "FIXED_AMOUNT" | "PERCENT_OF_SALARY";
  targetAmountCents: number | null;
  targetPercentage: number | null;
  targetProjectsCount: number | null;
}

export interface ExtraIncomeStats {
  period: PeriodView;
  months: number;
  salaryCents: number;
  extraGrossCents: number;
  extraNetCents: number;
  directedCents: number;
  undirectedCents: number;
  projects: number;
  targetCents: number | null;
  achievementPct: number;
  realIncreasePct: number;
}

const PERIOD_PARAM: Record<PeriodView, string> = { MONTH: "month", QUARTER: "quarter", SEMESTER: "semester", YEAR: "year" };

export function ExtraIncomeCard({ goal, stats }: { goal: ExtraIncomeGoalView | null; stats: ExtraIncomeStats }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [formOpen, setFormOpen] = useState(false);
  const [delOpen, setDelOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<"FIXED_AMOUNT" | "PERCENT_OF_SALARY">(goal?.mode ?? "FIXED_AMOUNT");
  const [amount, setAmount] = useState(goal?.targetAmountCents ? (goal.targetAmountCents / 100).toFixed(2).replace(".", ",") : "");
  const [percent, setPercent] = useState(goal?.targetPercentage ? String(goal.targetPercentage).replace(".", ",") : "");
  const [projects, setProjects] = useState(goal?.targetProjectsCount ? String(goal.targetProjectsCount) : "");

  function openForm() {
    setError(null);
    setMode(goal?.mode ?? "FIXED_AMOUNT");
    setAmount(goal?.targetAmountCents ? (goal.targetAmountCents / 100).toFixed(2).replace(".", ",") : "");
    setPercent(goal?.targetPercentage ? String(goal.targetPercentage).replace(".", ",") : "");
    setProjects(goal?.targetProjectsCount ? String(goal.targetProjectsCount) : "");
    setFormOpen(true);
  }

  function save() {
    setError(null);
    const cents = mode === "FIXED_AMOUNT" ? parseBRLToCents(amount) : null;
    const pct = mode === "PERCENT_OF_SALARY" ? Number(percent.replace(",", ".")) : null;
    if (mode === "FIXED_AMOUNT" && (!cents || cents <= 0)) return setError("Informe o valor mensal da meta.");
    if (mode === "PERCENT_OF_SALARY" && (!pct || pct <= 0)) return setError("Informe o percentual da meta.");
    const proj = projects.trim() ? Number(projects) : null;
    if (proj !== null && (!Number.isInteger(proj) || proj < 1)) return setError("Projetos por mês: número inteiro.");
    start(async () => {
      const r = await saveExtraIncomeGoalAction({
        mode,
        targetAmountCents: cents,
        targetPercentage: pct,
        targetProjectsCount: proj,
      });
      if (!r.ok) return setError(r.error);
      setFormOpen(false);
      router.refresh();
    });
  }

  function remove() {
    start(async () => {
      await removeExtraIncomeGoalAction();
      setDelOpen(false);
      router.refresh();
    });
  }

  const targetProjects = goal?.targetProjectsCount ? goal.targetProjectsCount * stats.months : null;
  const barPct = Math.min(100, stats.achievementPct);

  return (
    <Card id="renda-extra">
      <CardContent className="space-y-4 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <Briefcase className="h-4 w-4 text-primary" />
            <div>
              <div className="font-medium">Meta de renda extra</div>
              <div className="text-xs text-muted-foreground">
                {goal
                  ? goal.mode === "FIXED_AMOUNT"
                    ? `${formatBRL(goal.targetAmountCents ?? 0)} por mês`
                    : `+${String(goal.targetPercentage).replace(".", ",")}% sobre o salário`
                  : "Projetos e freelas além do salário"}
                {goal?.targetProjectsCount ? ` · ${goal.targetProjectsCount} projeto(s)/mês` : ""}
              </div>
            </div>
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={openForm}>
              <Pencil className="mr-1 h-4 w-4" /> {goal ? "Editar" : "Definir meta"}
            </Button>
            {goal && (
              <Button size="sm" variant="ghost" aria-label="Remover meta de renda extra" onClick={() => setDelOpen(true)}>
                <Trash2 className="h-4 w-4" />
              </Button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {(Object.keys(PERIOD_PARAM) as PeriodView[]).map((p) => (
            <Link
              key={p}
              href={`/metas?p=${PERIOD_PARAM[p]}#renda-extra`}
              scroll={false}
              className={cn(
                "rounded-full border px-3 py-1 text-sm",
                stats.period === p ? "border-brand bg-brand font-semibold text-white" : "bg-background hover:bg-accent",
              )}
            >
              {PERIOD_LABEL[p]}
            </Link>
          ))}
        </div>

        {goal && stats.targetCents !== null && (
          <div>
            <div className="mb-1 flex justify-between text-sm">
              <span>{formatBRL(stats.extraGrossCents)} recebidos</span>
              <span className="text-muted-foreground">meta {formatBRL(stats.targetCents)}</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-muted">
              <div className="bar-grow h-full rounded-full bg-primary" style={{ width: `${barPct}%` }} />
            </div>
            <div className="mt-1 flex justify-between text-xs text-muted-foreground">
              <span>{stats.achievementPct}% da meta</span>
              <span>
                {stats.extraGrossCents >= stats.targetCents
                  ? "Meta batida"
                  : `Faltam ${formatBRL(stats.targetCents - stats.extraGrossCents)}`}
              </span>
            </div>
          </div>
        )}

        <dl className="grid grid-cols-2 gap-3 text-sm md:grid-cols-3">
          <Stat label="Renda extra recebida" value={formatBRL(stats.extraGrossCents)} hint={`Líquida ${formatBRL(stats.extraNetCents)}`} />
          <Stat
            label="Aumento real sobre o salário"
            value={`+${stats.realIncreasePct.toFixed(1).replace(".", ",")}%`}
            hint={stats.salaryCents > 0 ? `Salário base ${formatBRL(stats.salaryCents)}/mês` : "Sem salário cadastrado"}
          />
          <Stat
            label="Projetos fechados"
            value={targetProjects ? `${stats.projects} de ${targetProjects}` : String(stats.projects)}
            hint="Receitas de renda extra recebidas"
          />
          <Stat label="Direcionado para metas" value={formatBRL(stats.directedCents)} />
          <Stat label="Caixa extra não direcionado" value={formatBRL(stats.undirectedCents)} />
        </dl>
      </CardContent>

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title="Meta de renda extra"
        description="Defina quanto você quer ganhar além do salário."
        footer={
          <Button onClick={save} disabled={pending}>
            Salvar
          </Button>
        }
      >
        <div className="space-y-3">
          <div className="flex gap-2">
            {(
              [
                ["FIXED_AMOUNT", "Valor fixo (R$)"],
                ["PERCENT_OF_SALARY", "% do salário"],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={cn(
                  "rounded-full border px-3 py-1.5 text-sm",
                  mode === m ? "border-brand bg-brand font-semibold text-white" : "bg-background hover:bg-accent",
                )}
              >
                {label}
              </button>
            ))}
          </div>
          {mode === "FIXED_AMOUNT" ? (
            <div>
              <Label>Meta por mês (R$)</Label>
              <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" />
            </div>
          ) : (
            <div>
              <Label>Aumento sobre o salário (%)</Label>
              <Input inputMode="decimal" value={percent} onChange={(e) => setPercent(e.target.value)} placeholder="20" />
            </div>
          )}
          <div>
            <Label>Projetos por mês (opcional)</Label>
            <Input inputMode="numeric" value={projects} onChange={(e) => setProjects(e.target.value)} placeholder="Ex.: 2" />
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
      </Modal>

      <ConfirmDialog
        open={delOpen}
        onCancel={() => setDelOpen(false)}
        busy={pending}
        title="Remover meta de renda extra"
        description="A meta será removida. Suas receitas de renda extra continuam intactas."
        confirmLabel="Remover"
        destructive
        onConfirm={remove}
      />
    </Card>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-semibold">{value}</dd>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
