"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Circle, Pencil, Trash2, Undo2 } from "lucide-react";
import { EditTransactionSheet, type EditCategory } from "@/components/edit-transaction";
import { ActionMenu, type MenuItem } from "@/components/ui/action-menu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ConfirmDialog, Modal } from "@/components/ui/modal";
import { formatBRL, parseBRLToCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import { deleteInstallmentsAction, refundCardPurchaseAction } from "@/server/cards";
import type { MonthTx } from "@/server/month";
import {
  deleteTransactionAction,
  resetTitheAutoAction,
  setPaidAction,
  setTitheAmountAction,
} from "@/server/transactions";

const METHOD_LABEL = { PIX: "Pix", DEBIT: "Débito", CREDIT_CARD: "Cartão", CASH: "Dinheiro" } as const;

type ActionResult = { ok: boolean; error?: string };

export function TransactionRow({ tx, categories }: { tx: MonthTx; categories: EditCategory[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [sheet, setSheet] = useState(false);
  const [dialog, setDialog] = useState<"delete" | "refund" | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [refundValue, setRefundValue] = useState("");

  const isTithe = tx.budgetGroup === "TITHE";
  const isIncome = tx.type === "INCOME";
  const isRefund = tx.amountCents < 0;
  const isCard = tx.paymentMethod === "CREDIT_CARD";
  const isParcel = Boolean(tx.installmentGroupId);
  const day = tx.dueDate.slice(8, 10) + "/" + tx.dueDate.slice(5, 7);

  function run(action: () => Promise<ActionResult>, after?: () => void, onFail?: (msg: string) => void) {
    setError(null);
    startTransition(async () => {
      const r = await action();
      if (!r.ok) {
        const msg = r.error ?? "Não foi possível concluir.";
        return onFail ? onFail(msg) : setError(msg);
      }
      setEditing(false);
      after?.();
      router.refresh();
    });
  }

  function saveTithe() {
    const cents = parseBRLToCents(value);
    if (cents === null || cents < 0) return setError("Valor inválido.");
    run(() => setTitheAmountAction(tx.id, cents));
  }

  function openRefund() {
    setDialogError(null);
    setRefundValue(String(tx.amountCents / 100).replace(".", ","));
    setDialog("refund");
  }

  function confirmRefund() {
    const cents = parseBRLToCents(refundValue);
    if (!cents || cents <= 0) return setDialogError("Informe o valor do estorno.");
    run(() => refundCardPurchaseAction(tx.id, cents), () => setDialog(null), setDialogError);
  }

  const menu: MenuItem[] = [];
  if (!isTithe && !isRefund) menu.push({ label: "Editar", icon: <Pencil className="h-4 w-4" />, onClick: () => setSheet(true) });
  if (isCard && !isRefund) menu.push({ label: "Registrar estorno", icon: <Undo2 className="h-4 w-4" />, onClick: openRefund });
  if (!isTithe) {
    menu.push({
      label: isParcel ? "Excluir…" : "Excluir",
      icon: <Trash2 className="h-4 w-4" />,
      destructive: true,
      onClick: () => {
        setDialogError(null);
        setDialog("delete");
      },
    });
  }

  return (
    <li className={cn("flex items-start gap-3 py-3", pending && "opacity-60")}>
      <button
        type="button"
        onClick={() => run(() => setPaidAction(tx.id, tx.status !== "PAID"))}
        aria-label={tx.status === "PAID" ? "Marcar como pendente" : "Marcar como pago"}
        className={cn("mt-0.5", tx.status === "PAID" ? "text-primary" : "text-muted-foreground")}
      >
        {tx.status === "PAID" ? <Check className="h-5 w-5" /> : <Circle className="h-5 w-5" />}
      </button>

      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{tx.title}</p>
        <p className="text-xs text-muted-foreground">
          {day} · {tx.installmentTotal ? `${tx.installmentCurrent}/${tx.installmentTotal} · ` : ""}
          {tx.categoryName ?? (isTithe ? "Dízimo automático" : isIncome ? (tx.incomeSource === "EXTRA_INCOME" ? "Renda extra" : "Salário") : "Sem categoria")} · {tx.cardName ?? METHOD_LABEL[tx.paymentMethod]}
          {tx.status === "PENDING" && " · pendente"}
          {isTithe && tx.isManualOverride && " · ajustado"}
        </p>
        {isTithe && editing && (
          <div className="mt-2 flex items-center gap-2">
            <Input className="h-8 w-32" inputMode="decimal" placeholder="0,00" value={value} onChange={(e) => setValue(e.target.value)} />
            <button type="button" className="text-xs font-medium text-primary" onClick={saveTithe}>Salvar</button>
            <button type="button" className="text-xs text-muted-foreground" onClick={() => setEditing(false)}>Cancelar</button>
          </div>
        )}
        {isTithe && !editing && (
          <div className="mt-1 flex gap-3 text-xs">
            <button type="button" className="text-primary" onClick={() => { setValue(String(tx.amountCents / 100).replace(".", ",")); setEditing(true); }}>
              Ajustar valor
            </button>
            {tx.isManualOverride && (
              <button type="button" className="text-muted-foreground" onClick={() => run(() => resetTitheAutoAction(tx.id))}>
                Voltar ao automático
              </button>
            )}
          </div>
        )}
        {error && <p className="mt-1 text-xs text-destructive">{error}</p>}
      </div>

      <p className={cn("pt-0.5 text-sm font-semibold", isIncome || isRefund ? "text-primary" : "text-foreground")}>
        {isIncome || isRefund ? "+" : "−"} {formatBRL(Math.abs(tx.amountCents))}
      </p>
      <div className="-mr-2 -mt-1 w-9">{menu.length > 0 && <ActionMenu items={menu} label={`Ações de ${tx.title}`} />}</div>

      {sheet && <EditTransactionSheet tx={tx} categories={categories} onClose={() => setSheet(false)} />}

      {/* Excluir lançamento simples */}
      <ConfirmDialog
        open={dialog === "delete" && !isParcel}
        title="Excluir lançamento?"
        description={`"${tx.title}" (${formatBRL(Math.abs(tx.amountCents))}) será removido.${isCard && !isRefund ? " Estornos ligados a ele também serão removidos." : ""}`}
        confirmLabel="Excluir"
        destructive
        busy={pending}
        error={dialogError}
        onCancel={() => setDialog(null)}
        onConfirm={() => run(() => deleteTransactionAction(tx.id), () => setDialog(null), setDialogError)}
      />

      {/* Excluir parcela: escolher o alcance */}
      <Modal
        open={dialog === "delete" && isParcel}
        onClose={() => setDialog(null)}
        title="Excluir parcela"
        description={`"${tx.title}" é parcelada (parcela ${tx.installmentCurrent} de ${tx.installmentTotal}). O que você quer excluir?`}
      >
        <div className="flex flex-col gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() => run(() => deleteTransactionAction(tx.id), () => setDialog(null), setDialogError)}
          >
            Só esta parcela
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={pending}
            onClick={() => run(() => deleteInstallmentsAction(tx.id), () => setDialog(null), setDialogError)}
          >
            Todas as parcelas ainda não pagas
          </Button>
          <Button type="button" variant="ghost" onClick={() => setDialog(null)}>Cancelar</Button>
        </div>
        {dialogError && <p className="text-sm text-destructive">{dialogError}</p>}
        <p className="text-xs text-muted-foreground">Parcelas já pagas permanecem no histórico.</p>
      </Modal>

      {/* Estorno */}
      <Modal
        open={dialog === "refund"}
        onClose={() => setDialog(null)}
        title="Registrar estorno"
        description={`Compra: ${tx.title} — ${formatBRL(tx.amountCents)}. O valor abate a fatura e devolve o limite.`}
        footer={
          <>
            <Button type="button" variant="outline" onClick={() => setDialog(null)} disabled={pending}>Cancelar</Button>
            <Button type="button" onClick={confirmRefund} disabled={pending}>{pending ? "Aguarde..." : "Registrar estorno"}</Button>
          </>
        }
      >
        <div className="space-y-1.5">
          <label htmlFor={`refund-${tx.id}`} className="text-sm font-medium">Valor do estorno (R$)</label>
          <Input id={`refund-${tx.id}`} autoFocus inputMode="decimal" value={refundValue} onChange={(e) => setRefundValue(e.target.value)} />
        </div>
        {dialogError && <p className="text-sm text-destructive">{dialogError}</p>}
      </Modal>
    </li>
  );
}
