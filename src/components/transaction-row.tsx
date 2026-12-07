"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Circle, Pencil, Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { formatBRL, parseBRLToCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import { EditTransactionSheet, type EditCategory } from "@/components/edit-transaction";
import type { MonthTx } from "@/server/month";
import {
  deleteTransactionAction,
  resetTitheAutoAction,
  setPaidAction,
  setTitheAmountAction,
} from "@/server/transactions";

const METHOD_LABEL = { PIX: "Pix", DEBIT: "Débito", CREDIT_CARD: "Cartão", CASH: "Dinheiro" } as const;

export function TransactionRow({ tx, categories }: { tx: MonthTx; categories: EditCategory[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [sheet, setSheet] = useState(false);

  const isTithe = tx.budgetGroup === "TITHE";
  const isIncome = tx.type === "INCOME";
  const day = tx.dueDate.slice(8, 10) + "/" + tx.dueDate.slice(5, 7);

  function run(action: () => Promise<{ ok: boolean; error?: string }>) {
    setError(null);
    startTransition(async () => {
      const r = await action();
      if (!r.ok) return setError(r.error ?? "Não foi possível concluir.");
      setEditing(false);
      router.refresh();
    });
  }

  function saveTithe() {
    const cents = parseBRLToCents(value);
    if (cents === null || cents < 0) return setError("Valor inválido.");
    run(() => setTitheAmountAction(tx.id, cents));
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
          {day} · {tx.categoryName ?? (isTithe ? "Dízimo automático" : isIncome ? (tx.incomeSource === "EXTRA_INCOME" ? "Renda extra" : "Salário") : "Sem categoria")} · {METHOD_LABEL[tx.paymentMethod]}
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

      <div className="text-right">
        <p className={cn("text-sm font-semibold", isIncome ? "text-primary" : "text-foreground")}>
          {isIncome ? "+" : "−"} {formatBRL(tx.amountCents)}
        </p>
        {!isTithe && (
          <button type="button" aria-label="Editar lançamento" className="mr-2 mt-1 text-muted-foreground hover:text-primary" onClick={() => setSheet(true)}>
            <Pencil className="h-4 w-4" />
          </button>
        )}
        {!isTithe && (
          <button
            type="button"
            aria-label="Excluir lançamento"
            className="mt-1 text-muted-foreground hover:text-destructive"
            onClick={() => {
              if (window.confirm(`Excluir "${tx.title}"?`)) run(() => deleteTransactionAction(tx.id));
            }}
          >
            <Trash2 className="h-4 w-4" />
          </button>
        )}
      </div>
      {sheet && <EditTransactionSheet tx={tx} categories={categories} onClose={() => setSheet(false)} />}
    </li>
  );
}
