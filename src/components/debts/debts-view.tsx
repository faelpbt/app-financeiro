"use client";

import { Donut } from "@/components/home/donut";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, HandCoins, Pencil, Plus, Trash2 } from "lucide-react";
import { ActionMenu } from "@/components/ui/action-menu";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/modal";
import { competenceLabel } from "@/lib/competence";
import { formatBRL } from "@/lib/money";
import { DebtForm } from "@/components/debts/debt-form";
import { deleteDebtAction, payNextInstallmentAction } from "@/server/debts";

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
  paymentMethod: "BOLETO" | "PIX" | "CREDIT_CARD";
  cardId: string | null;
  cardName: string | null;
  categoryId: string | null;
  categoryName: string | null;
  downPaymentCents: number;
}

export interface DebtCategoryOption {
  id: string;
  name: string;
  group: "NEEDS" | "LIFESTYLE" | "GOALS";
}

export interface DebtCardOption {
  id: string;
  name: string;
  /** Limite real disponível hoje (já considera as parcelas pendentes). */
  availableCents: number;
  closingDay: number;
  dueDay: number;
}


type Dialog =
  | { kind: "form"; debt: DebtSummary | null }
  | { kind: "pay"; debt: DebtSummary }
  | { kind: "delete"; debt: DebtSummary }
  | null;

export function DebtsView({ debts, competence, cards, categories }: { debts: DebtSummary[]; competence: string; cards: DebtCardOption[]; categories: DebtCategoryOption[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [error, setError] = useState<string | null>(null);

  function open(d: Dialog) {
    setError(null);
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

  const open_ = debts.filter((d) => !d.completed);
  const owed = open_.reduce((s, d) => s + d.remainingCents, 0);
  const monthDue = open_.filter((d) => d.monthStatus === "PENDING").reduce((s, d) => s + d.monthAmountCents, 0);

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm text-muted-foreground">Saldo a pagar</p>
          <p className="text-2xl font-extrabold tracking-tight">{formatBRL(owed)}</p>
          <p className="text-sm text-muted-foreground">parcelas pendentes do mês: <strong>{formatBRL(monthDue)}</strong></p>
        </div>
        <Button onClick={() => open({ kind: "form", debt: null })}>
          <Plus className="mr-1 h-4 w-4" /> Nova dívida
        </Button>
      </div>

      {open_.length > 0 && (
        <Card>
          <CardContent className="flex flex-col items-center gap-5 p-5 sm:flex-row">
            <Donut
              segments={[
                { value: owed, color: "#e0483b" },
                { value: Math.max(0, open_.reduce((s, d) => s + d.totalCents, 0) - owed), color: "#0f9f7e" },
              ]}
              size={130}
            >
              <div>
                <p className="text-lg font-extrabold leading-tight">{formatBRL(owed).replace(/,\d\d$/, "")}</p>
                <p className="text-xs text-muted-foreground">a quitar</p>
              </div>
            </Donut>
            <div className="w-full space-y-2 text-sm">
              <div className="flex justify-between"><span className="inline-flex items-center gap-1.5 font-semibold"><span className="size-2.5 rounded-full bg-coral" />Saldo devedor</span><strong>{formatBRL(owed)}</strong></div>
              <div className="flex justify-between"><span className="inline-flex items-center gap-1.5 font-semibold"><span className="size-2.5 rounded-full bg-mint" />Já pago</span><strong>{formatBRL(Math.max(0, open_.reduce((s, d) => s + d.totalCents, 0) - owed))}</strong></div>
              <div className="flex justify-between text-muted-foreground"><span className="font-semibold">Acordos abertos</span><strong className="text-foreground">{open_.length}</strong></div>
            </div>
          </CardContent>
        </Card>
      )}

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
                  
                  <div>
                    <div className="text-base font-extrabold">{d.creditor}</div>
                    <div className="text-xs text-muted-foreground">
                      {d.paymentMethod === "CREDIT_CARD" ? `Cartão ${d.cardName ?? ""}`.trim() : d.paymentMethod === "PIX" ? "PIX" : "Boleto"}
                      {d.categoryName ? ` · ${d.categoryName}` : ""} ·{" "}
                      {d.completed ? "Quitada" : d.paymentMethod === "CREDIT_CARD" ? "na fatura" : `vence todo dia ${d.dueDay}`} · {formatBRL(d.installmentCents)} por parcela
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

              <div className="space-y-2">
                <div className="flex gap-1">
                  {Array.from({ length: Math.min(d.totalInstallments, 24) }, (_, i) => (
                    <span
                      key={i}
                      className={`h-2 flex-1 rounded-full ${i < Math.round((d.paidInstallments / d.totalInstallments) * Math.min(d.totalInstallments, 24)) ? "bg-mint" : "bg-muted"}`}
                    />
                  ))}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <p className="text-xs font-semibold text-muted-foreground">Parcela</p>
                    <p className="text-base font-extrabold">{formatBRL(d.installmentCents)}</p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-muted-foreground">Falta</p>
                    <p className="text-base font-extrabold">{formatBRL(d.remainingCents)}</p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-muted-foreground">Início → fim</p>
                    <p className="text-sm font-extrabold">{competenceLabel(d.startCompetence)} → {competenceLabel(d.endCompetence)}</p>
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">
                  Já pago <strong className="text-foreground">{formatBRL(d.totalCents - d.remainingCents + d.downPaymentCents)}</strong>
                  {d.downPaymentCents > 0 && <> (entrada de {formatBRL(d.downPaymentCents)} em dinheiro + {d.paidInstallments} de {d.totalInstallments} parcelas)</>}
                  {d.downPaymentCents === 0 && <> ({d.paidInstallments} de {d.totalInstallments} parcelas)</>}
                </p>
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
                  <Button variant="dark" onClick={() => open({ kind: "pay", debt: d })}>
                    <CheckCircle2 className="mr-1 h-4 w-4" /> Quitar parcela
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      <DebtForm
        open={dialog?.kind === "form"}
        debt={dialog?.kind === "form" ? dialog.debt : null}
        cards={cards}
        categories={categories}
        onClose={() => setDialog(null)}
        onSaved={() => {
          setDialog(null);
          router.refresh();
        }}
      />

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
