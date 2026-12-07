"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Pause, Pencil, Play, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatBRL, parseBRLToCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import {
  createRuleAction,
  deleteRuleAction,
  setRuleActiveAction,
  updateRuleAction,
  type RuleFormInput,
} from "@/server/rules";

export interface RuleRow {
  id: string;
  title: string;
  amountCents: number;
  type: "INCOME" | "EXPENSE";
  budgetGroup: "NEEDS" | "LIFESTYLE" | "GOALS" | "TITHE";
  paymentMethod: "PIX" | "DEBIT" | "CREDIT_CARD" | "CASH";
  categoryId: string | null;
  dayOfMonth: number;
  active: boolean;
  incideDizimo: boolean;
}
export interface RuleCategory { id: string; name: string; defaultBudgetGroup: string }

const METHODS = [{ value: "PIX", label: "Pix" }, { value: "DEBIT", label: "Débito" }, { value: "CASH", label: "Dinheiro" }] as const;

export function RulesManager({ rules, categories }: { rules: RuleRow[]; categories: RuleCategory[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | "new" | null>(null);
  const [type, setType] = useState<"INCOME" | "EXPENSE">("EXPENSE");
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [day, setDay] = useState("5");
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [method, setMethod] = useState<"PIX" | "DEBIT" | "CASH">("PIX");
  const [tithe, setTithe] = useState(true);
  const [applyCurrent, setApplyCurrent] = useState(false);

  const expenseCategories = categories.filter((c) => c.defaultBudgetGroup !== "TITHE");

  function openForm(r?: RuleRow) {
    setError(null);
    setApplyCurrent(false);
    setEditingId(r?.id ?? "new");
    setType(r?.type ?? "EXPENSE");
    setTitle(r?.title ?? "");
    setAmount(r ? (r.amountCents / 100).toFixed(2).replace(".", ",") : "");
    setDay(String(r?.dayOfMonth ?? 5));
    setCategoryId(r?.categoryId ?? null);
    setMethod(r && r.paymentMethod !== "CREDIT_CARD" ? r.paymentMethod : "PIX");
    setTithe(r?.incideDizimo ?? true);
  }

  function save() {
    setError(null);
    const amountCents = parseBRLToCents(amount);
    if (!amountCents || amountCents <= 0) return setError("Informe o valor.");
    const cat = expenseCategories.find((c) => c.id === categoryId);
    const budgetGroup = cat && cat.defaultBudgetGroup !== "TITHE" ? (cat.defaultBudgetGroup as RuleFormInput["budgetGroup"]) : "NEEDS";
    const input: RuleFormInput = {
      title,
      amountCents,
      type,
      budgetGroup,
      paymentMethod: method,
      categoryId: type === "EXPENSE" ? categoryId : null,
      dayOfMonth: Number(day),
      incideDizimo: tithe,
    };
    start(async () => {
      const r = editingId === "new" ? await createRuleAction(input) : await updateRuleAction(editingId!, input, applyCurrent);
      if (!r.ok) return setError(r.error);
      setEditingId(null);
      router.refresh();
    });
  }

  function toggle(r: RuleRow) {
    const pause = r.active;
    const applyNow = pause
      ? window.confirm("Pausar esta conta fixa?\n\nOK = remover também o pendente deste mês.\nCancelar = manter o pendente deste mês (só os próximos meses são removidos).")
      : false;
    start(async () => {
      const res = await setRuleActiveAction(r.id, !r.active, applyNow);
      if (!res.ok) setError(res.error);
      else router.refresh();
    });
  }

  function remove(r: RuleRow) {
    if (!window.confirm(`Excluir "${r.title}"? Os lançamentos já pagos permanecem no histórico.`)) return;
    const applyNow = window.confirm("Remover também o lançamento pendente deste mês?\n\nOK = sim, remover.\nCancelar = manter este mês.");
    start(async () => {
      const res = await deleteRuleAction(r.id, applyNow);
      if (!res.ok) setError(res.error);
      else router.refresh();
    });
  }

  const chip = (active: boolean) =>
    cn("rounded-full border px-3 py-1.5 text-sm transition-colors", active ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-accent");

  return (
    <div className="space-y-3">
      {rules.length === 0 && <p className="text-sm text-muted-foreground">Nenhuma conta fixa cadastrada.</p>}
      <ul className="divide-y">
        {rules.map((r) => (
          <li key={r.id} className={cn("flex items-center gap-3 py-2.5", !r.active && "opacity-60")}>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{r.title}{!r.active && " (pausada)"}</p>
              <p className="text-xs text-muted-foreground">
                Todo dia {r.dayOfMonth} · {r.type === "INCOME" ? "Receita" : categories.find((c) => c.id === r.categoryId)?.name ?? "Sem categoria"}
              </p>
            </div>
            <p className={cn("text-sm font-semibold", r.type === "INCOME" && "text-primary")}>{formatBRL(r.amountCents)}</p>
            <button type="button" aria-label="Editar" className="text-muted-foreground hover:text-primary" onClick={() => openForm(r)}><Pencil className="h-4 w-4" /></button>
            <button type="button" aria-label={r.active ? "Pausar" : "Reativar"} className="text-muted-foreground hover:text-primary" onClick={() => toggle(r)}>
              {r.active ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
            </button>
            <button type="button" aria-label="Excluir" className="text-muted-foreground hover:text-destructive" onClick={() => remove(r)}><Trash2 className="h-4 w-4" /></button>
          </li>
        ))}
      </ul>

      {editingId ? (
        <div className="space-y-3 rounded-md border p-3">
          {editingId === "new" && (
            <div className="flex gap-2">
              <button type="button" className={chip(type === "EXPENSE")} onClick={() => setType("EXPENSE")}>Despesa</button>
              <button type="button" className={chip(type === "INCOME")} onClick={() => setType("INCOME")}>Receita</button>
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="r-title">Título</Label>
            <Input id="r-title" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="r-amount">Valor</Label>
              <Input id="r-amount" inputMode="decimal" placeholder="0,00" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="r-day">Dia do mês</Label>
              <Input id="r-day" type="number" min={1} max={31} value={day} onChange={(e) => setDay(e.target.value)} />
            </div>
          </div>
          {type === "EXPENSE" && (
            <div className="space-y-1.5">
              <Label>Categoria</Label>
              <div className="flex flex-wrap gap-2">
                {expenseCategories.map((c) => (
                  <button key={c.id} type="button" className={chip(categoryId === c.id)} onClick={() => setCategoryId(categoryId === c.id ? null : c.id)}>{c.name}</button>
                ))}
              </div>
            </div>
          )}
          <div className="space-y-1.5">
            <Label>{type === "EXPENSE" ? "Pagamento" : "Recebido por"}</Label>
            <div className="flex gap-2">
              {METHODS.map((m) => <button key={m.value} type="button" className={chip(method === m.value)} onClick={() => setMethod(m.value)}>{m.label}</button>)}
            </div>
          </div>
          {type === "INCOME" && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={tithe} onChange={(e) => setTithe(e.target.checked)} /> Calcular dízimo (10%)
            </label>
          )}
          {editingId !== "new" && (
            <label className="flex items-start gap-2 rounded-md bg-muted p-2 text-sm">
              <input type="checkbox" className="mt-1" checked={applyCurrent} onChange={(e) => setApplyCurrent(e.target.checked)} />
              <span>Atualizar também o lançamento pendente deste mês. Os já pagos nunca são alterados; os meses futuros sempre seguem a nova regra.</span>
            </label>
          )}
          {error && <p className="text-sm text-destructive">{error}</p>}
          <div className="flex gap-2">
            <Button type="button" onClick={save} disabled={pending}>{pending ? "Salvando..." : "Salvar"}</Button>
            <Button type="button" variant="outline" onClick={() => setEditingId(null)}>Cancelar</Button>
          </div>
        </div>
      ) : (
        <>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <Button type="button" variant="outline" onClick={() => openForm()}>Nova conta fixa</Button>
        </>
      )}
    </div>
  );
}
