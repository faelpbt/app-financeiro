"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Pause, Pencil, Play, Plus, Trash2 } from "lucide-react";
import { ActionMenu } from "@/components/ui/action-menu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmDialog, Modal } from "@/components/ui/modal";
import { monthlyProvisionCents } from "@/lib/engines/sinking-engine";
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
  frequency: "MONTHLY" | "ANNUAL";
  referenceMonth: number | null;
  /** Saldo atual do fundo de provisão (só regras anuais). */
  fundCents: number;
}
export interface RuleCategory { id: string; name: string; defaultBudgetGroup: string }

const MONTH_NAMES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
const METHODS = [{ value: "PIX", label: "Pix" }, { value: "DEBIT", label: "Débito" }, { value: "CASH", label: "Dinheiro" }] as const;

export function RulesManager({ rules, categories }: { rules: RuleRow[]; categories: RuleCategory[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [formFor, setFormFor] = useState<string | "new" | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ kind: "pause" | "delete"; rule: RuleRow } | null>(null);
  const [applyCurrent, setApplyCurrent] = useState(false);
  const [type, setType] = useState<"INCOME" | "EXPENSE">("EXPENSE");
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [day, setDay] = useState("5");
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [method, setMethod] = useState<"PIX" | "DEBIT" | "CASH">("PIX");
  const [tithe, setTithe] = useState(true);
  const [frequency, setFrequency] = useState<"MONTHLY" | "ANNUAL">("MONTHLY");
  const [refMonth, setRefMonth] = useState(1);
  const [initialFund, setInitialFund] = useState("");

  const expenseCategories = categories.filter((c) => c.defaultBudgetGroup !== "TITHE");

  function openForm(r?: RuleRow) {
    setFormError(null);
    setApplyCurrent(false);
    setFormFor(r?.id ?? "new");
    setType(r?.type ?? "EXPENSE");
    setTitle(r?.title ?? "");
    setAmount(r ? (r.amountCents / 100).toFixed(2).replace(".", ",") : "");
    setDay(String(r?.dayOfMonth ?? 5));
    setCategoryId(r?.categoryId ?? null);
    setMethod(r && r.paymentMethod !== "CREDIT_CARD" ? r.paymentMethod : "PIX");
    setTithe(r?.incideDizimo ?? true);
    setFrequency(r?.frequency ?? "MONTHLY");
    setRefMonth(r?.referenceMonth ?? new Date().getMonth() + 1);
    setInitialFund("");
  }

  function save() {
    setFormError(null);
    const amountCents = parseBRLToCents(amount);
    if (!amountCents || amountCents <= 0) return setFormError("Informe o valor.");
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
      frequency,
      referenceMonth: frequency === "ANNUAL" ? refMonth : null,
      initialFundCents: frequency === "ANNUAL" && formFor === "new" ? (parseBRLToCents(initialFund || "0") ?? 0) : undefined,
    };
    start(async () => {
      const r = formFor === "new" ? await createRuleAction(input) : await updateRuleAction(formFor!, input, applyCurrent);
      if (!r.ok) return setFormError(r.error);
      setFormFor(null);
      router.refresh();
    });
  }

  function reactivate(r: RuleRow) {
    setError(null);
    start(async () => {
      const res = await setRuleActiveAction(r.id, true, false);
      if (!res.ok) setError(res.error);
      else router.refresh();
    });
  }

  function runConfirm() {
    if (!confirm) return;
    setError(null);
    start(async () => {
      const res =
        confirm.kind === "pause"
          ? await setRuleActiveAction(confirm.rule.id, false, applyCurrent)
          : await deleteRuleAction(confirm.rule.id, applyCurrent);
      if (!res.ok) return setError(res.error);
      setConfirm(null);
      router.refresh();
    });
  }

  function askConfirm(kind: "pause" | "delete", rule: RuleRow) {
    setError(null);
    setApplyCurrent(false);
    setConfirm({ kind, rule });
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
                {r.frequency === "ANNUAL"
                  ? `Anual · vence em ${MONTH_NAMES[(r.referenceMonth ?? 1) - 1]}, dia ${r.dayOfMonth} · provisão ${formatBRL(monthlyProvisionCents(r.amountCents))}/mês · fundo ${formatBRL(r.fundCents)}`
                  : `Todo dia ${r.dayOfMonth} · ${r.type === "INCOME" ? "Receita" : categories.find((c) => c.id === r.categoryId)?.name ?? "Sem categoria"}`}
              </p>
            </div>
            <p className={cn("text-sm font-semibold", r.type === "INCOME" && "text-primary")}>{formatBRL(r.amountCents)}</p>
            <ActionMenu
              label={`Ações de ${r.title}`}
              items={[
                { label: "Editar", icon: <Pencil className="h-4 w-4" />, onClick: () => openForm(r) },
                r.active
                  ? { label: "Pausar", icon: <Pause className="h-4 w-4" />, onClick: () => askConfirm("pause", r) }
                  : { label: "Reativar", icon: <Play className="h-4 w-4" />, onClick: () => reactivate(r) },
                { label: "Excluir", icon: <Trash2 className="h-4 w-4" />, destructive: true, onClick: () => askConfirm("delete", r) },
              ]}
            />
          </li>
        ))}
      </ul>

      {error && !confirm && <p className="text-sm text-destructive">{error}</p>}
      <Button type="button" variant="outline" onClick={() => openForm()}>
        <Plus className="h-4 w-4" /> Nova conta fixa
      </Button>

      <Modal
        open={formFor !== null}
        onClose={() => setFormFor(null)}
        title={formFor === "new" ? "Nova conta fixa" : "Editar conta fixa"}
        footer={
          <>
            <Button type="button" variant="outline" onClick={() => setFormFor(null)} disabled={pending}>Cancelar</Button>
            <Button type="button" onClick={save} disabled={pending}>{pending ? "Salvando..." : "Salvar"}</Button>
          </>
        }
      >
        {formFor === "new" && (
          <div className="flex gap-2">
            <button type="button" className={chip(type === "EXPENSE")} onClick={() => setType("EXPENSE")}>Despesa</button>
            <button type="button" className={chip(type === "INCOME")} onClick={() => { setType("INCOME"); setFrequency("MONTHLY"); }}>Receita</button>
          </div>
        )}
        {formFor === "new" && type === "EXPENSE" && (
          <div className="space-y-1.5">
            <Label>Frequência</Label>
            <div className="flex gap-2">
              <button type="button" className={chip(frequency === "MONTHLY")} onClick={() => setFrequency("MONTHLY")}>Mensal</button>
              <button type="button" className={chip(frequency === "ANNUAL")} onClick={() => setFrequency("ANNUAL")}>Anual (provisão)</button>
            </div>
          </div>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="r-title">Título</Label>
          <Input id="r-title" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="r-amount">{frequency === "ANNUAL" ? "Valor anual" : "Valor"}</Label>
            <Input id="r-amount" inputMode="decimal" placeholder="0,00" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="r-day">{frequency === "ANNUAL" ? "Dia do vencimento" : "Dia do mês"}</Label>
            <Input id="r-day" type="number" min={1} max={31} value={day} onChange={(e) => setDay(e.target.value)} />
          </div>
        </div>
        {frequency === "ANNUAL" && (
          <div className="space-y-3 rounded-md border p-3">
            <div className="space-y-1.5">
              <Label>Mês de vencimento</Label>
              <div className="flex flex-wrap gap-2">
                {MONTH_NAMES.map((n, i) => (
                  <button key={n} type="button" className={chip(refMonth === i + 1)} onClick={() => setRefMonth(i + 1)}>{n}</button>
                ))}
              </div>
            </div>
            {formFor === "new" && (
              <div className="space-y-1.5">
                <Label htmlFor="r-fund">Já guardado para isso (R$)</Label>
                <Input id="r-fund" inputMode="decimal" placeholder="0,00" value={initialFund} onChange={(e) => setInitialFund(e.target.value)} />
              </div>
            )}
            {(parseBRLToCents(amount) ?? 0) > 0 && (
              <p className="text-xs text-muted-foreground">
                Provisão de {formatBRL(monthlyProvisionCents(parseBRLToCents(amount) ?? 0))} por mês (1/12) em Necessidades, guardada num fundo. No mês de vencimento o pagamento sai do fundo, sem pesar duas vezes no orçamento.
              </p>
            )}
          </div>
        )}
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
        {formFor !== "new" && (
          <label className="flex items-start gap-2 rounded-md bg-muted p-3 text-sm">
            <input type="checkbox" className="mt-1" checked={applyCurrent} onChange={(e) => setApplyCurrent(e.target.checked)} />
            <span>Atualizar também o lançamento pendente deste mês. Os já pagos nunca são alterados; os meses futuros sempre seguem a nova regra.</span>
          </label>
        )}
        {formError && <p className="text-sm text-destructive">{formError}</p>}
      </Modal>

      <ConfirmDialog
        open={confirm !== null}
        title={confirm?.kind === "pause" ? "Pausar conta fixa?" : "Excluir conta fixa?"}
        description={
          confirm?.kind === "pause"
            ? `"${confirm.rule.title}" deixa de gerar lançamentos nos próximos meses. Você pode reativá-la depois.`
            : confirm?.rule.frequency === "ANNUAL"
              ? `"${confirm.rule.title}" deixa de existir. Se o fundo de provisão estiver zerado, ele também é removido; com saldo, continua como meta comum. Lançamentos já pagos permanecem no histórico.`
              : `"${confirm?.rule.title ?? ""}" deixa de existir. Lançamentos já pagos permanecem no histórico.`
        }
        confirmLabel={confirm?.kind === "pause" ? "Pausar" : "Excluir"}
        destructive={confirm?.kind === "delete"}
        busy={pending}
        error={error}
        onCancel={() => { setConfirm(null); setError(null); }}
        onConfirm={runConfirm}
      >
        <label className="flex items-start gap-2 rounded-md bg-muted p-3 text-sm">
          <input type="checkbox" className="mt-1" checked={applyCurrent} onChange={(e) => setApplyCurrent(e.target.checked)} />
          <span>Remover também o lançamento pendente deste mês. Os meses futuros sempre são removidos.</span>
        </label>
      </ConfirmDialog>
    </div>
  );
}
