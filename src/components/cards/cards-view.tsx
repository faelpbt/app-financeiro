"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CreditCard as CardIcon, Pencil, Plus, Power, Trash2 } from "lucide-react";
import { TransactionRow } from "@/components/transaction-row";
import type { EditCategory } from "@/components/edit-transaction";
import { ActionMenu } from "@/components/ui/action-menu";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmDialog, Modal } from "@/components/ui/modal";
import { competenceLabel } from "@/lib/competence";
import { formatBRL, parseBRLToCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { MonthTx } from "@/server/month";
import {
  createCardAction,
  deleteCardAction,
  setCardActiveAction,
  setInvoicePaidAction,
  updateCardAction,
} from "@/server/cards";

export interface CardSummary {
  id: string;
  name: string;
  limitCents: number;
  closingDay: number;
  dueDay: number;
  active: boolean;
  /** Tudo que está em aberto no cartão (fatura atual + parcelas futuras não pagas). */
  unpaidCents: number;
  availableCents: number;
  /** Parcelas futuras (competências depois da selecionada) ainda não pagas. */
  futureCents: number;
  invoiceCents: number;
  invoicePaid: boolean;
  invoiceDueDate: string;
  invoiceTxs: MonthTx[];
}

function fmtDate(iso: string) {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

export function CardsView({
  cards,
  competence,
  categories,
}: {
  cards: CardSummary[];
  competence: string;
  categories: EditCategory[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [formFor, setFormFor] = useState<string | "new" | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<CardSummary | null>(null);
  const [name, setName] = useState("");
  const [limit, setLimit] = useState("");
  const [closing, setClosing] = useState("");
  const [due, setDue] = useState("");

  const monthName = (() => {
    const raw = competenceLabel(competence);
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  })();

  function openForm(c?: CardSummary) {
    setFormError(null);
    setFormFor(c?.id ?? "new");
    setName(c?.name ?? "");
    setLimit(c ? (c.limitCents / 100).toFixed(2).replace(".", ",") : "");
    setClosing(c ? String(c.closingDay) : "");
    setDue(c ? String(c.dueDay) : "");
  }

  function save() {
    setFormError(null);
    const limitCents = parseBRLToCents(limit);
    if (!limitCents || limitCents <= 0) return setFormError("Informe o limite do cartão.");
    const payload = { name, limitCents, closingDay: Number(closing), dueDay: Number(due) };
    if (!(payload.closingDay >= 1 && payload.closingDay <= 31) || !(payload.dueDay >= 1 && payload.dueDay <= 31)) {
      return setFormError("Dias de fechamento e vencimento devem estar entre 1 e 31.");
    }
    start(async () => {
      const r = formFor === "new" ? await createCardAction(payload) : await updateCardAction(formFor!, payload);
      if (!r.ok) return setFormError(r.error);
      setFormFor(null);
      router.refresh();
    });
  }

  function run(action: () => Promise<{ ok: boolean; error?: string }>, after?: () => void) {
    setError(null);
    start(async () => {
      const r = await action();
      if (!r.ok) return setError(r.error ?? "Não foi possível concluir.");
      after?.();
      router.refresh();
    });
  }

  return (
    <div className="space-y-5">
      {cards.length === 0 && (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 p-8 text-center">
            <CardIcon className="h-8 w-8 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">
              Cadastre seu primeiro cartão para lançar compras, acompanhar a fatura e o limite real.
            </p>
            <Button type="button" onClick={() => openForm()}><Plus className="h-4 w-4" /> Novo cartão</Button>
          </CardContent>
        </Card>
      )}

      {cards.map((c) => {
        const usedPct = c.limitCents > 0 ? Math.min(100, Math.max(0, Math.round((c.unpaidCents / c.limitCents) * 100))) : 0;
        const over = c.availableCents < 0;
        const status = c.invoiceTxs.length === 0 ? "Sem lançamentos" : c.invoicePaid ? "Paga" : "Em aberto";
        return (
          <section key={c.id} className={cn("space-y-3", !c.active && "opacity-60")}>
            {/* Cartão */}
            <div className="rounded-2xl bg-gradient-to-br from-primary to-primary/70 p-5 text-primary-foreground shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="flex items-center gap-2 text-base font-semibold">
                    <CardIcon className="h-5 w-5" /> {c.name}
                    {!c.active && <span className="rounded-full bg-white/20 px-2 py-0.5 text-xs font-normal">desativado</span>}
                  </p>
                  <p className="mt-0.5 text-xs opacity-80">Fecha dia {c.closingDay} · vence dia {c.dueDay}</p>
                </div>
                <ActionMenu
                  light
                  label={`Ações do cartão ${c.name}`}
                  items={[
                    { label: "Editar cartão", icon: <Pencil className="h-4 w-4" />, onClick: () => openForm(c) },
                    {
                      label: c.active ? "Desativar cartão" : "Reativar cartão",
                      icon: <Power className="h-4 w-4" />,
                      onClick: () => run(() => setCardActiveAction(c.id, !c.active)),
                    },
                    { label: "Excluir cartão", icon: <Trash2 className="h-4 w-4" />, destructive: true, onClick: () => setDeleting(c) },
                  ]}
                />
              </div>
              <p className="mt-5 text-xs opacity-80">Limite disponível</p>
              <p className={cn("text-3xl font-semibold tracking-tight", over && "text-red-200")}>{formatBRL(c.availableCents)}</p>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/25">
                <div className="h-full rounded-full bg-white" style={{ width: `${usedPct}%` }} />
              </div>
              <div className="mt-2 flex flex-wrap justify-between gap-x-4 text-xs opacity-90">
                <span>Em aberto {formatBRL(c.unpaidCents)} de {formatBRL(c.limitCents)}</span>
                {c.futureCents > 0 && <span>Parcelas futuras {formatBRL(c.futureCents)}</span>}
              </div>
            </div>

            {/* Fatura do mês */}
            <Card>
              <CardContent className="space-y-3 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs text-muted-foreground">Fatura de {monthName} · vence {fmtDate(c.invoiceDueDate)}</p>
                    <p className="text-xl font-semibold">{formatBRL(c.invoiceCents)}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span
                      className={cn(
                        "rounded-full px-2.5 py-1 text-xs font-medium",
                        c.invoiceTxs.length === 0 ? "bg-muted text-muted-foreground" : c.invoicePaid ? "bg-primary/10 text-primary" : "bg-amber-100 text-amber-800",
                      )}
                    >
                      {status}
                    </span>
                    {c.invoiceTxs.length > 0 && (
                      <Button
                        type="button"
                        size="sm"
                        variant={c.invoicePaid ? "outline" : "default"}
                        disabled={pending}
                        onClick={() => run(() => setInvoicePaidAction(c.id, competence, !c.invoicePaid))}
                      >
                        {c.invoicePaid ? "Desfazer pagamento" : "Marcar como paga"}
                      </Button>
                    )}
                  </div>
                </div>
                {c.invoiceTxs.length > 0 && (
                  <ul className="divide-y border-t">
                    {c.invoiceTxs.map((tx) => (
                      <TransactionRow key={tx.id} tx={tx} categories={categories} />
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </section>
        );
      })}

      {error && <p className="text-sm text-destructive">{error}</p>}

      {cards.length > 0 && (
        <Button type="button" variant="outline" onClick={() => openForm()}>
          <Plus className="h-4 w-4" /> Novo cartão
        </Button>
      )}

      {/* Cadastro / edição */}
      <Modal
        open={formFor !== null}
        onClose={() => setFormFor(null)}
        title={formFor === "new" ? "Novo cartão" : "Editar cartão"}
        footer={
          <>
            <Button type="button" variant="outline" onClick={() => setFormFor(null)} disabled={pending}>Cancelar</Button>
            <Button type="button" onClick={save} disabled={pending}>{pending ? "Salvando..." : "Salvar"}</Button>
          </>
        }
      >
        <div className="space-y-1.5">
          <Label htmlFor="cc-name">Nome do cartão</Label>
          <Input id="cc-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="cc-limit">Limite total (R$)</Label>
          <Input id="cc-limit" inputMode="decimal" placeholder="0,00" value={limit} onChange={(e) => setLimit(e.target.value)} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="cc-closing">Dia de fechamento</Label>
            <Input id="cc-closing" type="number" min={1} max={31} value={closing} onChange={(e) => setClosing(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cc-due">Dia de vencimento</Label>
            <Input id="cc-due" type="number" min={1} max={31} value={due} onChange={(e) => setDue(e.target.value)} />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">Compras feitas depois do dia de fechamento entram na fatura do mês seguinte.</p>
        {formError && <p className="text-sm text-destructive">{formError}</p>}
      </Modal>

      {/* Exclusão */}
      <ConfirmDialog
        open={deleting !== null}
        title="Excluir cartão?"
        description={`"${deleting?.name ?? ""}" será removido. Se tiver lançamentos, desative-o para preservar o histórico.`}
        confirmLabel="Excluir"
        destructive
        busy={pending}
        error={error}
        onCancel={() => { setDeleting(null); setError(null); }}
        onConfirm={() => deleting && run(() => deleteCardAction(deleting.id), () => setDeleting(null))}
      />
    </div>
  );
}
