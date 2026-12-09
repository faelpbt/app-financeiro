"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatBRL, parseBRLToCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { MonthTx } from "@/server/month";
import { updateTransactionAction } from "@/server/transactions";

export interface EditCategory {
  id: string;
  name: string;
  defaultBudgetGroup: "TITHE" | "NEEDS" | "LIFESTYLE" | "GOALS";
}

const METHODS = [
  { value: "PIX", label: "Pix" },
  { value: "DEBIT", label: "Débito" },
  { value: "CASH", label: "Dinheiro" },
] as const;

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-full border px-3 py-1.5 text-sm transition-colors",
        active ? "border-brand bg-brand font-semibold text-white" : "bg-background hover:bg-accent",
      )}
    >
      {children}
    </button>
  );
}

export function EditTransactionSheet({
  tx,
  categories,
  onClose,
}: {
  tx: MonthTx;
  categories: EditCategory[];
  onClose: () => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const isIncome = tx.type === "INCOME";

  const [title, setTitle] = useState(tx.title);
  const [amount, setAmount] = useState((tx.amountCents / 100).toFixed(2).replace(".", ","));
  const [date, setDate] = useState(tx.dueDate);
  const [categoryId, setCategoryId] = useState<string | null>(tx.categoryId);
  const [method, setMethod] = useState<"PIX" | "DEBIT" | "CASH">(
    tx.paymentMethod === "CREDIT_CARD" ? "PIX" : tx.paymentMethod,
  );
  const [paid, setPaid] = useState(tx.status === "PAID");
  const [incideDizimo, setIncideDizimo] = useState(tx.incideDizimo);

  const expenseCategories = categories.filter((c) => c.defaultBudgetGroup !== "TITHE");
  const locked = tx.paymentMethod === "CREDIT_CARD";

  function save() {
    setError(null);
    const amountCents = parseBRLToCents(amount);
    if (!amountCents || amountCents <= 0) return setError("Informe o valor.");
    startTransition(async () => {
      const r = await updateTransactionAction(tx.id, {
        type: tx.type,
        title: title.trim() || tx.title,
        amountCents,
        categoryId: isIncome ? null : categoryId,
        paymentMethod: locked ? "PIX" : method,
        dueDate: date,
        paid,
        incomeSource: isIncome ? (tx.incomeSource ?? "EXTRA_INCOME") : undefined,
        incideDizimo: isIncome ? incideDizimo : undefined,
      });
      if (!r.ok) return setError(r.error);
      onClose();
      router.refresh();
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 duration-200 animate-in fade-in md:items-center" onClick={onClose}>
      <div
        className="max-h-[92vh] w-full max-w-md space-y-4 overflow-y-auto rounded-t-2xl bg-card p-5 md:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Editar lançamento</h2>
          <button type="button" onClick={onClose} aria-label="Fechar" className="rounded-md p-1 hover:bg-accent">
            <X className="h-5 w-5" />
          </button>
        </div>

        {locked && (
          <p className="rounded-md border p-2 text-xs text-muted-foreground">
            Lançamento no cartão: valor, data e parcelas seguem a fatura. Aqui você altera título, categoria e status.
          </p>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="ed-title">Título</Label>
          <Input id="ed-title" value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ed-amount">Valor</Label>
          <Input id="ed-amount" inputMode="decimal" value={amount} disabled={locked} onChange={(e) => setAmount(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ed-date">Data</Label>
          <Input id="ed-date" type="date" value={date} disabled={locked} onChange={(e) => setDate(e.target.value)} />
        </div>

        {!isIncome && (
          <div className="space-y-1.5">
            <Label>Categoria</Label>
            <div className="flex flex-wrap gap-2">
              {expenseCategories.map((c) => (
                <Chip key={c.id} active={categoryId === c.id} onClick={() => setCategoryId(categoryId === c.id ? null : c.id)}>
                  {c.name}
                </Chip>
              ))}
            </div>
          </div>
        )}

        {!locked && (
          <div className="space-y-1.5">
            <Label>{isIncome ? "Recebido por" : "Pagamento"}</Label>
            <div className="flex gap-2">
              {METHODS.map((m) => (
                <Chip key={m.value} active={method === m.value} onClick={() => setMethod(m.value)}>
                  {m.label}
                </Chip>
              ))}
            </div>
          </div>
        )}

        {isIncome && (
          <label className="flex items-center gap-2 rounded-md border p-3 text-sm">
            <input type="checkbox" checked={incideDizimo} onChange={(e) => setIncideDizimo(e.target.checked)} />
            <span>
              Calcular dízimo (10%)
              {incideDizimo && (parseBRLToCents(amount) ?? 0) > 0 && (
                <span className="text-muted-foreground"> — {formatBRL(Math.round(((parseBRLToCents(amount) ?? 0) * 10) / 100))}</span>
              )}
            </span>
          </label>
        )}

        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={paid} onChange={(e) => setPaid(e.target.checked)} />
          {isIncome ? "Já foi recebido" : "Já foi pago"}
        </label>

        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button type="button" className="w-full" size="lg" onClick={save} disabled={pending}>
          {pending ? "Salvando..." : "Salvar alterações"}
        </Button>
      </div>
    </div>
  );
}
