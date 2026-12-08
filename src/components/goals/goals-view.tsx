"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowDownToLine, ArrowUpFromLine, Pencil, Plus, Target, Trash2 } from "lucide-react";
import { ActionMenu } from "@/components/ui/action-menu";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmDialog, Modal } from "@/components/ui/modal";
import { addMonths, competenceLabel, todayBelem } from "@/lib/competence";
import { formatBRL, parseBRLToCents } from "@/lib/money";
import {
  contributeToGoalAction,
  createGoalAction,
  deleteGoalAction,
  updateGoalAction,
  withdrawFromGoalAction,
} from "@/server/goals";

export interface GoalSummary {
  id: string;
  title: string;
  targetCents: number;
  currentCents: number;
  monthlyCents: number;
  emergency: boolean;
  sinking: boolean;
  targetAuto: boolean;
  completed: boolean;
  pct: number;
  remainingCents: number;
  monthsLeft: number | null;
}

type Dialog =
  | { kind: "form"; goal: GoalSummary | null }
  | { kind: "contribute"; goal: GoalSummary }
  | { kind: "withdraw"; goal: GoalSummary }
  | { kind: "delete"; goal: GoalSummary }
  | null;

const centsToInput = (c: number) => (c / 100).toFixed(2).replace(".", ",");

export function GoalsView({
  goals,
  competence,
  extraCashCents,
}: {
  goals: GoalSummary[];
  competence: string;
  extraCashCents: number;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [error, setError] = useState<string | null>(null);

  // campos dos modais
  const [title, setTitle] = useState("");
  const [target, setTarget] = useState("");
  const [current, setCurrent] = useState("");
  const [monthly, setMonthly] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayBelem());
  const [reason, setReason] = useState("");
  const [useExtra, setUseExtra] = useState(false);

  function open(d: Dialog) {
    setError(null);
    setAmount("");
    setReason("");
    setUseExtra(false);
    setDate(todayBelem());
    if (d?.kind === "form") {
      const g = d.goal;
      setTitle(g?.title ?? "");
      setTarget(g ? centsToInput(g.targetCents) : "");
      setCurrent(g ? centsToInput(g.currentCents) : "0,00");
      setMonthly(g ? centsToInput(g.monthlyCents) : "");
    }
    setDialog(d);
  }

  function run(fn: () => Promise<{ ok: boolean; error?: string }>) {
    setError(null);
    start(async () => {
      const r = await fn();
      if (!r.ok) return setError(r.error ?? "Não foi possível concluir.");
      setDialog(null);
      router.refresh();
    });
  }

  function submitForm() {
    const t = parseBRLToCents(target);
    const c = parseBRLToCents(current || "0");
    const m = parseBRLToCents(monthly || "0");
    if (t === null || c === null || m === null) return setError("Valor inválido.");
    const input = { title, targetCents: t, currentCents: c, monthlyCents: m };
    const g = dialog?.kind === "form" ? dialog.goal : null;
    run(() => (g ? updateGoalAction(g.id, input) : createGoalAction(input)));
  }

  function submitAmount(kind: "contribute" | "withdraw") {
    if (dialog?.kind !== kind) return;
    const cents = parseBRLToCents(amount);
    if (cents === null || cents <= 0) return setError("Informe um valor válido.");
    const goalId = dialog.goal.id;
    run(() =>
      kind === "contribute"
        ? contributeToGoalAction({ goalId, amountCents: cents, date, useExtraCash: useExtra })
        : withdrawFromGoalAction({ goalId, amountCents: cents, reason: reason || undefined, date }),
    );
  }

  const totalSaved = goals.reduce((s, g) => s + g.currentCents, 0);

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Metas financeiras</h1>
          <p className="text-sm text-muted-foreground">
            Guardado em metas: <strong>{formatBRL(totalSaved)}</strong>
          </p>
        </div>
        <Button onClick={() => open({ kind: "form", goal: null })}>
          <Plus className="mr-1 h-4 w-4" /> Nova meta
        </Button>
      </div>

      {goals.length === 0 && (
        <Card>
          <CardContent className="p-6 text-center text-sm text-muted-foreground">
            Nenhuma meta ainda. Crie a primeira para acompanhar seus aportes.
          </CardContent>
        </Card>
      )}

      <div className="grid gap-3 md:grid-cols-2">
        {goals.map((g) => (
          <Card key={g.id}>
            <CardContent className="space-y-3 p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Target className="h-4 w-4 text-primary" />
                  <div>
                    <div className="font-medium">{g.title}</div>
                    <div className="text-xs text-muted-foreground">
                      {g.emergency ? "Reserva de emergência" : g.sinking ? "Fundo de provisão" : "Meta"}
                      {g.completed && " · Concluída"}
                    </div>
                  </div>
                </div>
                {!g.sinking && <ActionMenu
                  items={[
                    { label: "Editar", icon: <Pencil className="h-4 w-4" />, onClick: () => open({ kind: "form", goal: g }) },
                    ...(g.emergency
                      ? []
                      : [
                          {
                            label: "Excluir",
                            icon: <Trash2 className="h-4 w-4" />,
                            destructive: true,
                            onClick: () => open({ kind: "delete", goal: g }),
                          },
                        ]),
                  ]}
                />}
              </div>

              <div>
                <div className="mb-1 flex justify-between text-sm">
                  <span>{formatBRL(g.currentCents)}</span>
                  <span className="text-muted-foreground">de {formatBRL(g.targetCents)}</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, g.pct)}%` }} />
                </div>
                <div className="mt-1 flex justify-between text-xs text-muted-foreground">
                  <span>{g.pct}%</span>
                  <span>
                    {g.completed
                      ? "Meta atingida"
                      : g.monthsLeft !== null
                        ? `Faltam ${formatBRL(g.remainingCents)} · ~${competenceLabel(addMonths(competence, g.monthsLeft))}`
                        : `Faltam ${formatBRL(g.remainingCents)} · sem aporte mensal`}
                  </span>
                </div>
              </div>

              {g.monthlyCents > 0 && (
                <div className="text-xs text-muted-foreground">Aporte mensal planejado: {formatBRL(g.monthlyCents)}</div>
              )}

              <div className="flex gap-2">
                <Button size="sm" onClick={() => open({ kind: "contribute", goal: g })}>
                  <ArrowDownToLine className="mr-1 h-4 w-4" /> Aportar
                </Button>
                <Button size="sm" variant="outline" disabled={g.currentCents <= 0} onClick={() => open({ kind: "withdraw", goal: g })}>
                  <ArrowUpFromLine className="mr-1 h-4 w-4" /> Resgatar
                </Button>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Criar / editar */}
      <Modal
        open={dialog?.kind === "form"}
        onClose={() => setDialog(null)}
        title={dialog?.kind === "form" && dialog.goal ? "Editar meta" : "Nova meta"}
        footer={
          <Button onClick={submitForm} disabled={pending}>
            Salvar
          </Button>
        }
      >
        <div className="space-y-3">
          <div>
            <Label>Nome</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex.: Viagem, Notebook" />
          </div>
          <div>
            <Label>Valor-alvo (R$)</Label>
            <Input inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="0,00" />
          </div>
          <div>
            <Label>Já guardado (R$)</Label>
            <Input inputMode="decimal" value={current} onChange={(e) => setCurrent(e.target.value)} />
          </div>
          <div>
            <Label>Aporte mensal planejado (R$)</Label>
            <Input inputMode="decimal" value={monthly} onChange={(e) => setMonthly(e.target.value)} placeholder="0,00" />
            <p className="mt-1 text-xs text-muted-foreground">Vira uma previsão pendente todo mês (dia 5).</p>
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
      </Modal>

      {/* Aportar */}
      <Modal
        open={dialog?.kind === "contribute"}
        onClose={() => setDialog(null)}
        title={dialog?.kind === "contribute" ? `Aportar em ${dialog.goal.title}` : ""}
        footer={
          <Button onClick={() => submitAmount("contribute")} disabled={pending}>
            Confirmar aporte
          </Button>
        }
      >
        <div className="space-y-3">
          <div>
            <Label>Valor (R$)</Label>
            <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" autoFocus />
          </div>
          <div>
            <Label>Data</Label>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={useExtra} onChange={(e) => setUseExtra(e.target.checked)} />
            Usar caixa extra (disponível: {formatBRL(extraCashCents)})
          </label>
          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
      </Modal>

      {/* Resgatar */}
      <Modal
        open={dialog?.kind === "withdraw"}
        onClose={() => setDialog(null)}
        title={dialog?.kind === "withdraw" ? `Resgatar de ${dialog.goal.title}` : ""}
        description={dialog?.kind === "withdraw" ? `Saldo: ${formatBRL(dialog.goal.currentCents)}` : undefined}
        footer={
          <Button onClick={() => submitAmount("withdraw")} disabled={pending}>
            Confirmar resgate
          </Button>
        }
      >
        <div className="space-y-3">
          <div>
            <Label>Valor (R$)</Label>
            <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" autoFocus />
          </div>
          <div>
            <Label>Data</Label>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div>
            <Label>Motivo (opcional)</Label>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={40} />
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
      </Modal>

      <ConfirmDialog
        open={dialog?.kind === "delete"}
        onCancel={() => setDialog(null)}
        busy={pending}
        error={error}
        title="Excluir meta"
        description={
          dialog?.kind === "delete"
            ? `Excluir "${dialog.goal.title}"? Previsões pendentes serão removidas; aportes já pagos permanecem no extrato.`
            : ""
        }
        confirmLabel="Excluir"
        destructive
        onConfirm={() => dialog?.kind === "delete" && run(() => deleteGoalAction(dialog.goal.id))}
      />
    </div>
  );
}
