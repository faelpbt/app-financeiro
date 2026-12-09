"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, CreditCard as CardIcon, Pencil, Plus, Power, Trash2 } from "lucide-react";
import { TransactionRow } from "@/components/transaction-row";
import type { EditCategory } from "@/components/edit-transaction";
import { Carousel } from "@/components/ui/carousel";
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

  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  function toggle(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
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

      <Carousel>
        {cards.map((c) => {
          const usedPct = c.limitCents > 0 ? Math.min(100, Math.max(0, Math.round((c.unpaidCents / c.limitCents) * 100))) : 0;
          const over = c.availableCents < 0;
          const status = c.invoiceTxs.length === 0 ? "Sem lançamentos" : c.invoicePaid ? "Paga" : "Em aberto";
          const isOpen = expanded.has(c.id);
          return (
            <section key={c.id} className={cn("flex flex-col overflow-hidden rounded-2xl border bg-card", !c.active && "opacity-60")}>
              {/* Cartão */}
              <div className="bg-gradient-to-br from-brand to-[#2f6d6e] p-4 text-white">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 truncate text-sm font-bold">
                      <CardIcon className="h-4 w-4 shrink-0" /> <span className="truncate">{c.name}</span>
                      {!c.active && <span className="rounded-full bg-white/20 px-2 py-0.5 text-[10px] font-normal">desativado</span>}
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
                <p className="mt-3 text-xs opacity-80">Limite real disponível</p>
                <p className={cn("text-2xl font-extrabold tracking-tight", over && "text-red-200")}>{formatBRL(c.availableCents)}</p>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/25">
                  <div className="bar-grow h-full rounded-full bg-white" style={{ width: `${usedPct}%` }} />
                </div>
                <div className="mt-1.5 flex flex-wrap justify-between gap-x-3 text-[11px] opacity-90">
                  <span>Em aberto {formatBRL(c.unpaidCents)} de {formatBRL(c.limitCents)}</span>
                  {c.futureCents > 0 && <span>Futuras {formatBRL(c.futureCents)}</span>}
                </div>
              </div>

              {/* Fatura do mês */}
              <div className="flex flex-1 flex-col gap-2 p-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-[11px] text-muted-foreground">Fatura de {monthName} · vence {fmtDate(c.invoiceDueDate)}</p>
                    <p className="text-lg font-extrabold">{formatBRL(c.invoiceCents)}</p>
                  </div>
                  <span
                    className={cn(
                      "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium",
                      c.invoiceTxs.length === 0 ? "bg-muted text-muted-foreground" : c.invoicePaid ? "bg-mint/10 text-mint" : "bg-coral/10 text-coral",
                    )}
                  >
                    {status}
                  </span>
                </div>
                {c.invoiceTxs.length > 0 && (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      variant={c.invoicePaid ? "outline" : "destructive"}
                      disabled={pending}
                      onClick={() => run(() => setInvoicePaidAction(c.id, competence, !c.invoicePaid))}
                    >
                      {c.invoicePaid ? "Desfazer pagamento" : `Pagar fatura · libera ${formatBRL(c.invoiceCents)}`}
                    </Button>
                    <button
                      type="button"
                      onClick={() => toggle(c.id)}
                      className="flex items-center justify-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground"
                    >
                      {isOpen ? "Ocultar lançamentos" : `Ver lançamentos (${c.invoiceTxs.length})`}
                      <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", isOpen && "rotate-180")} />
                    </button>
                    {isOpen && (
                      <ul className="divide-y border-t">
                        {c.invoiceTxs.map((tx) => (
                          <TransactionRow key={tx.id} tx={tx} categories={categories} />
                        ))}
                      </ul>
                    )}
                  </>
                )}
              </div>
            </section>
          );
        })}
      </Carousel>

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
