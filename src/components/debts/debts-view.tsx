"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, HandCoins, Pencil, Plus, Trash2 } from "lucide-react";
import { ActionMenu } from "@/components/ui/action-menu";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmDialog, Modal } from "@/components/ui/modal";
import { competenceLabel } from "@/lib/competence";
import { derivedInstallments } from "@/lib/engines/debt-engine";
import { formatBRL, parseBRLToCents } from "@/lib/money";
import { createDebtAction, deleteDebtAction, payNextInstallmentAction, updateDebtAction } from "@/server/debts";

export interface DebtSummary {
  id: string;
  creditor: string;
  totalCents: number;
  installmentCents: number;
  nextInstallmentCents: number;
  lastInstallmentCents: number;
  totalInstallments: number;
  paidInstallments: number;
  remainingInstallments: number;
  remainingCents: number;
  pct: number;
  dueDay: number;
  startCompetence: string;
  endCompetence: string;
  completed: boolean;
  /** Situação da parcela da competência vigente (null = sem parcela neste mês). */
  monthStatus: "PENDING" | "PAID" | null;
  monthAmountCents: number;
}

type Dialog =
  | { kind: "form"; debt: DebtSummary | null }
  | { kind: "pay"; debt: DebtSummary }
  | { kind: "delete"; debt: DebtSummary }
  | null;

const centsToInput = (c: number) => (c / 100).toFixed(2).replace(".", ",");

export function DebtsView({ debts, competence }: { debts: DebtSummary[]; competence: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [error, setError] = useState<string | null>(null);

  const [creditor, setCreditor] = useState("");
  const [total, setTotal] = useState("");
  const [installment, setInstallment] = useState("");
  const [paid, setPaid] = useState("0");
  const [dueDay, setDueDay] = useState("");
  const [startMonth, setStartMonth] = useState(competence);

  function open(d: Dialog) {
    setError(null);
    if (d?.kind === "form") {
      const x = d.debt;
      setCreditor(x?.creditor ?? "");
      setTotal(x ? centsToInput(x.totalCents) : "");
      setInstallment(x ? centsToInput(x.installmentCents) : "");
      setPaid(x ? String(x.paidInstallments) : "0");
      setDueDay(x ? String(x.dueDay) : "");
      setStartMonth(x?.startCompetence ?? competence);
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
    const t = parseBRLToCents(total);
    const i = parseBRLToCents(installment);
    if (t === null || i === null) return setError("Valor inválido.");
    const input = {
      creditor,
      totalCents: t,
      installmentCents: i,
      paidInstallments: Number(paid || 0),
      dueDay: Number(dueDay),
      startCompetence: startMonth,
    };
    if (!Number.isInteger(input.paidInstallments) || !Number.isInteger(input.dueDay)) {
      return setError("Informe números inteiros em parcelas pagas e dia de vencimento.");
    }
    const d = dialog?.kind === "form" ? dialog.debt : null;
    run(() => (d ? updateDebtAction(d.id, input) : createDebtAction(input)));
  }

  const tCents = parseBRLToCents(total || "0");
  const iCents = parseBRLToCents(installment || "0");
  const previewCount =
    tCents && iCents && tCents > 0 && iCents > 0 ? derivedInstallments(tCents, iCents, Math.max(0, Number(paid) || 0)) : null;

  const open_ = debts.filter((d) => !d.completed);
  const owed = open_.reduce((s, d) => s + d.remainingCents, 0);
  const monthDue = open_.filter((d) => d.monthStatus === "PENDING").reduce((s, d) => s + d.monthAmountCents, 0);

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Dívidas e acordos</h1>
          <p className="text-sm text-muted-foreground">
            Saldo a pagar: <strong>{formatBRL(owed)}</strong> · parcelas pendentes do mês: <strong>{formatBRL(monthDue)}</strong>
          </p>
        </div>
        <Button onClick={() => open({ kind: "form", debt: null })}>
          <Plus className="mr-1 h-4 w-4" /> Nova dívida
        </Button>
      </div>

      {debts.length === 0 && (
        <Card>
          <CardContent className="p-6 text-center text-sm text-muted-foreground">
            Nenhuma dívida cadastrada. Cadastre um acordo ou parcelamento para projetar as parcelas todo mês.
          </CardContent>
        </Card>
      )}

      <div className="grid gap-3 md:grid-cols-2">
        {debts.map((d) => (
          <Card key={d.id}>
            <CardContent className="space-y-3 p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <HandCoins className="h-4 w-4 text-primary" />
                  <div>
                    <div className="font-medium">{d.creditor}</div>
                    <div className="text-xs text-muted-foreground">
                      {d.completed ? "Quitada" : `Vence todo dia ${d.dueDay}`} · {formatBRL(d.installmentCents)} por parcela
                      {d.lastInstallmentCents !== d.installmentCents && ` (última ${formatBRL(d.lastInstallmentCents)})`}
                    </div>
                  </div>
                </div>
                <ActionMenu
                  items={[
                    { label: "Editar", icon: <Pencil className="h-4 w-4" />, onClick: () => open({ kind: "form", debt: d }) },
                    { label: "Excluir", icon: <Trash2 className="h-4 w-4" />, destructive: true, onClick: () => open({ kind: "delete", debt: d }) },
                  ]}
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between text-sm">
                  <span>
                    {d.paidInstallments} de {d.totalInstallments} parcelas pagas
                  </span>
                  <span className="text-muted-foreground">{d.pct}%</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-primary" style={{ width: `${d.pct}%` }} />
                </div>
                <div className="mt-1 flex justify-between text-xs text-muted-foreground">
                  <span>
                    {d.completed ? "Nada a pagar" : `Faltam ${d.remainingInstallments} · ${formatBRL(d.remainingCents)}`}
                  </span>
                  <span>Término: {competenceLabel(d.endCompetence)}</span>
                </div>
              </div>

              {!d.completed && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-muted-foreground">
                    {d.monthStatus === "PAID"
                      ? "Parcela deste mês paga"
                      : d.monthStatus === "PENDING"
                        ? "Parcela deste mês pendente"
                        : "Sem parcela neste mês"}
                  </span>
                  <Button size="sm" onClick={() => open({ kind: "pay", debt: d })}>
                    <CheckCircle2 className="mr-1 h-4 w-4" /> Quitar parcela
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      <Modal
        open={dialog?.kind === "form"}
        onClose={() => setDialog(null)}
        title={dialog?.kind === "form" && dialog.debt ? "Editar dívida" : "Nova dívida"}
        description="As parcelas pendentes são refeitas com os novos dados."
        footer={
          <Button onClick={submitForm} disabled={pending}>
            Salvar
          </Button>
        }
      >
        <div className="space-y-3">
          <div>
            <Label>Credor</Label>
            <Input value={creditor} onChange={(e) => setCreditor(e.target.value)} placeholder="Ex.: Banco X, Loja Y" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Valor total (R$)</Label>
              <Input inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} placeholder="0,00" />
            </div>
            <div>
              <Label>Valor da parcela (R$)</Label>
              <Input inputMode="decimal" value={installment} onChange={(e) => setInstallment(e.target.value)} placeholder="0,00" />
            </div>
            <div>
              <Label>Já pagas</Label>
              <Input inputMode="numeric" value={paid} onChange={(e) => setPaid(e.target.value)} />
            </div>
            <div>
              <Label>Dia de vencimento</Label>
              <Input inputMode="numeric" value={dueDay} onChange={(e) => setDueDay(e.target.value)} placeholder="1 a 31" />
            </div>
            <div>
              <Label>Mês da 1ª parcela</Label>
              <Input type="month" value={startMonth} onChange={(e) => setStartMonth(e.target.value)} />
            </div>
          </div>
          {previewCount !== null && (
            <p className="text-xs text-muted-foreground">
              O valor total é fixo: {previewCount} parcela{previewCount === 1 ? "" : "s"} no total. Mudar a parcela ou o total
              recalcula a quantidade; a última parcela leva o resto.
            </p>
          )}
          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
      </Modal>

      <ConfirmDialog
        open={dialog?.kind === "pay"}
        onCancel={() => setDialog(null)}
        busy={pending}
        error={error}
        title="Quitar parcela"
        description={
          dialog?.kind === "pay"
            ? `Registrar o pagamento da parcela ${dialog.debt.paidInstallments + 1}/${dialog.debt.totalInstallments} de "${dialog.debt.creditor}" (${formatBRL(dialog.debt.nextInstallmentCents)})?`
            : ""
        }
        confirmLabel="Quitar"
        onConfirm={() => dialog?.kind === "pay" && run(() => payNextInstallmentAction(dialog.debt.id))}
      />

      <ConfirmDialog
        open={dialog?.kind === "delete"}
        onCancel={() => setDialog(null)}
        busy={pending}
        error={error}
        title="Excluir dívida"
        description={
          dialog?.kind === "delete"
            ? `Excluir "${dialog.debt.creditor}"? As parcelas pendentes serão removidas; as já pagas permanecem no extrato.`
            : ""
        }
        confirmLabel="Excluir"
        destructive
        onConfirm={() => dialog?.kind === "delete" && run(() => deleteDebtAction(dialog.debt.id))}
      />
    </div>
  );
}
