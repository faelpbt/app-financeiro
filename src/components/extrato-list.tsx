"use client";

import { useMemo, useState } from "react";
import { TransactionRow } from "@/components/transaction-row";
import type { EditCategory } from "@/components/edit-transaction";
import { Segmented } from "@/components/ui/segmented";
import { cn } from "@/lib/utils";
import type { MonthTx } from "@/server/month";

type Opt = { value: string; label: string };

function Select({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: Opt[] }) {
  return (
    <label className="text-xs font-semibold text-muted-foreground">
      {label}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn("mt-1 block h-11 w-full rounded-xl border border-input bg-card px-3 text-sm font-medium text-foreground")}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </label>
  );
}

export function ExtratoList({ txs, categories }: { txs: MonthTx[]; categories: EditCategory[] }) {
  const [type, setType] = useState("ALL");
  const [status, setStatus] = useState("ALL");
  const [group, setGroup] = useState("ALL");
  const [category, setCategory] = useState("ALL");
  const [method, setMethod] = useState("ALL");

  const filtered = useMemo(
    () =>
      txs.filter(
        (t) =>
          (type === "ALL" || t.type === type) &&
          (status === "ALL" || t.status === status) &&
          (group === "ALL" || t.budgetGroup === group) &&
          (category === "ALL" || t.categoryId === category) &&
          (method === "ALL" || t.paymentMethod === method),
      ),
    [txs, type, status, group, category, method],
  );
  const active = [type, status, group, category, method].some((v) => v !== "ALL");

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Segmented value={type} onChange={setType} options={[{ value: "ALL", label: "Tudo" }, { value: "INCOME", label: "Receitas" }, { value: "EXPENSE", label: "Despesas" }]} />
        <Segmented value={status} onChange={setStatus} options={[{ value: "ALL", label: "Todos" }, { value: "PAID", label: "Pagos" }, { value: "PENDING", label: "Pendentes" }]} />
        <Segmented value={method} onChange={setMethod} options={[{ value: "ALL", label: "Todo meio" }, { value: "PIX", label: "Pix" }, { value: "DEBIT", label: "Débito" }, { value: "CASH", label: "Dinheiro" }, { value: "CREDIT_CARD", label: "Cartão" }]} />
      </div>
      <div className="grid grid-cols-2 gap-2 sm:max-w-md">
        <Select label="Grupo" value={group} onChange={setGroup} options={[{ value: "ALL", label: "Todos os grupos" }, { value: "NEEDS", label: "Necessidades" }, { value: "LIFESTYLE", label: "Estilo de vida" }, { value: "GOALS", label: "Metas" }, { value: "TITHE", label: "Dízimo" }]} />
        <Select label="Categoria" value={category} onChange={setCategory} options={[{ value: "ALL", label: "Todas as categorias" }, ...categories.map((c) => ({ value: c.id, label: c.name }))]} />
      </div>
      {active && (
        <button
          type="button"
          className="text-xs font-bold text-mint"
          onClick={() => { setType("ALL"); setStatus("ALL"); setGroup("ALL"); setCategory("ALL"); setMethod("ALL"); }}
        >
          Limpar filtros ({filtered.length} de {txs.length})
        </button>
      )}
      {filtered.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">
          {txs.length === 0 ? "Nenhum lançamento neste mês. Toque no botão + para registrar." : "Nenhum lançamento com esses filtros."}
        </p>
      ) : (
        <div className="space-y-1">
          {Object.entries(
            filtered.reduce<Record<string, MonthTx[]>>((acc, t) => {
              (acc[t.dueDate] ??= []).push(t);
              return acc;
            }, {}),
          )
            .sort(([a], [b]) => (a < b ? 1 : -1))
            .map(([date, list]) => (
              <section key={date}>
                <h3 className="pb-1 pt-3 text-xs font-bold text-muted-foreground">{date.slice(8, 10)}/{date.slice(5, 7)}</h3>
                <ul className="divide-y">
                  {list.map((tx) => (
                    <TransactionRow key={tx.id} tx={tx} categories={categories} />
                  ))}
                </ul>
              </section>
            ))}
        </div>
      )}
    </div>
  );
}
