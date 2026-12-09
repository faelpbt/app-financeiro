"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Modal } from "@/components/ui/modal";
import { Segmented } from "@/components/ui/segmented";
import { addMonths, competenceLabel } from "@/lib/competence";
import { invoiceCompetence, invoiceDueDate } from "@/lib/engines/card-engine";
import { dueDateFor } from "@/lib/engines/projection-engine";
import { formatBRL, parseBRLToCents } from "@/lib/money";
import { createDebtsAction, updateDebtAction } from "@/server/debts";
import type { DebtCardOption, DebtCategoryOption, DebtSummary } from "@/components/debts/debts-view";

type PayMode = "BOLETO" | "PIX" | "CARD" | "CARD_DOWN";
/** Cada linha de cartão é uma dívida: valor da parcela × quantidade de parcelas. */
interface Line {
  key: number;
  cardId: string;
  parcel: string;
  count: string;
}

const centsToInput = (c: number) => (c / 100).toFixed(2).replace(".", ",");
const todayIso = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Belem" });
const dateBR = (iso: string) => iso.split("-").reverse().join("/");

/** Seletor sem lista nativa: começa vazio e abre uma lista rolável só ao clicar. */
interface PickOption {
  id: string;
  label: string;
  hint?: string;
  disabled?: boolean;
}
function OptionPicker({
  options,
  value,
  placeholder,
  onChange,
  clearLabel,
}: {
  title?: string;
  options: PickOption[];
  value: string;
  placeholder: string;
  onChange: (id: string) => void;
  /** Quando informado, a lista ganha uma opção para voltar a "nenhum". */
  clearLabel?: string;
}) {
  const [pos, setPos] = useState<{ left: number; width: number; top?: number; bottom?: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const chosen = options.find((o) => o.id === value);
  const close = () => setPos(null);

  const toggle = () => {
    if (pos) return close();
    const r = btnRef.current?.getBoundingClientRect();
    if (!r) return;
    const below = window.innerHeight - r.bottom;
    // Abre para cima quando falta espaço embaixo.
    setPos(
      below < 220 && r.top > below
        ? { left: r.left, width: r.width, bottom: window.innerHeight - r.top + 4 }
        : { left: r.left, width: r.width, top: r.bottom + 4 },
    );
  };

  useEffect(() => {
    if (!pos) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      close();
    };
    const onScroll = (e: Event) => {
      if (!(e.target instanceof Node && listRef.current?.contains(e.target))) close();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", close);
    };
  }, [pos]);
  const listRef = useRef<HTMLDivElement>(null);

  const pick = (id: string) => {
    onChange(id);
    close();
  };
  const item = "flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-sm hover:bg-accent disabled:opacity-40";

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={toggle}
        className="flex h-10 w-full items-center justify-between rounded-xl border border-input bg-background px-3 text-sm"
      >
        <span className={chosen ? "font-semibold" : "text-muted-foreground"}>{chosen ? `${chosen.label}${chosen.hint ? ` · ${chosen.hint}` : ""}` : placeholder}</span>
        <ChevronDown className="h-4 w-4 text-muted-foreground" />
      </button>
      {pos &&
        createPortal(
          <>
            <div className="fixed inset-0 z-[70]" onClick={close} />
            <div
              ref={listRef}
              className="fixed z-[71] max-h-52 overflow-y-auto rounded-xl border bg-card p-1 shadow-lg duration-150 animate-in fade-in zoom-in-95"
              style={{ left: pos.left, width: pos.width, top: pos.top, bottom: pos.bottom }}
            >
              {clearLabel && (
                <button type="button" onClick={() => pick("")} className={`${item} text-muted-foreground`}>
                  {clearLabel}
                </button>
              )}
              {options.map((o) => (
                <button key={o.id} type="button" disabled={o.disabled} onClick={() => pick(o.id)} className={item}>
                  <span className="min-w-0 flex-1 truncate font-medium">{o.label}</span>
                  {o.hint && <span className="shrink-0 text-xs text-muted-foreground">{o.hint}</span>}
                  <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                    {o.id === value && <Check className="h-4 w-4 text-mint" />}
                  </span>
                </button>
              ))}
            </div>
          </>,
          document.body,
        )}
    </>
  );
}

const GROUP_LABEL = { NEEDS: "Necessidades", LIFESTYLE: "Estilo de vida", GOALS: "Objetivos" } as const;

function values(parcel: string, count: string) {
  const p = parseBRLToCents(parcel) ?? 0;
  const n = Number(count);
  if (!(p > 0) || !Number.isInteger(n) || n < 1) return null;
  return { p, n, total: p * n };
}

export function DebtForm({
  debt,
  open,
  onClose,
  onSaved,
  cards,
  categories,
}: {
  debt: DebtSummary | null;
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  cards: DebtCardOption[];
  categories: DebtCategoryOption[];
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [seed, setSeed] = useState<string | null>(null);

  const [mode, setMode] = useState<PayMode>("BOLETO");
  const [creditor, setCreditor] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [paid, setPaid] = useState("0");
  // Boleto e PIX
  const [parcel, setParcel] = useState("");
  const [count, setCount] = useState("");
  const [firstDue, setFirstDue] = useState(todayIso());
  // Cartão
  const [lines, setLines] = useState<Line[]>([]);
  const [purchaseDate, setPurchaseDate] = useState(todayIso());
  const [downPayment, setDownPayment] = useState("");

  // Reinicia os campos sempre que o diálogo abre para outra dívida (ou para uma nova).
  const seedKey = open ? (debt?.id ?? "new") : null;
  if (seedKey !== seed) {
    setSeed(seedKey);
    if (open) {
      setError(null);
      const x = debt;
      const isCardDebt = x?.paymentMethod === "CREDIT_CARD";
      setCreditor(x?.creditor ?? "");
      setCategoryId(x?.categoryId ?? "");
      setPaid(x ? String(x.paidInstallments) : "0");
      setMode(!x ? "BOLETO" : x.paymentMethod === "CREDIT_CARD" ? (x.downPaymentCents > 0 ? "CARD_DOWN" : "CARD") : x.paymentMethod);
      setParcel(x && !isCardDebt ? centsToInput(x.installmentCents) : "");
      setCount(x && !isCardDebt ? String(x.totalInstallments) : "");
      setFirstDue(x && !isCardDebt ? dueDateFor(x.startCompetence, x.dueDay) : todayIso());
      setPurchaseDate(x ? "" : todayIso());
      setDownPayment(x && x.downPaymentCents > 0 ? centsToInput(x.downPaymentCents) : "");
      setLines([
        {
          key: 1,
          cardId: x?.cardId ?? "",
          parcel: x && isCardDebt ? centsToInput(x.installmentCents) : "",
          count: x && isCardDebt ? String(x.totalInstallments) : "",
        },
      ]);
    }
  }

  const editing = !!debt;
  const isCard = mode === "CARD" || mode === "CARD_DOWN";

  function setLine(key: number, patch: Partial<Line>) {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }
  function addLine() {
    setLines((ls) => [...ls, { key: Math.max(0, ...ls.map((l) => l.key)) + 1, cardId: "", parcel: "", count: "" }]);
  }

  function submit() {
    setError(null);
    const paidInstallments = Number(paid || 0);
    if (!Number.isInteger(paidInstallments) || paidInstallments < 0) return setError("Informe um número inteiro em parcelas já pagas.");
    let call: Promise<{ ok: boolean; error?: string }>;

    if (!isCard) {
      const v = values(parcel, count);
      if (!v) return setError("Informe o valor da parcela e a quantidade de parcelas.");
      const input = {
        creditor,
        paymentMethod: mode as "BOLETO" | "PIX",
        installmentCents: v.p,
        totalInstallments: v.n,
        paidInstallments,
        firstDueDate: firstDue || null,
        categoryId: categoryId || null,
      };
      call = debt ? updateDebtAction(debt.id, input) : createDebtsAction([input]);
    } else {
      const down = mode === "CARD_DOWN" ? (parseBRLToCents(downPayment) ?? 0) : 0;
      if (mode === "CARD_DOWN" && !(down > 0)) return setError("Informe o valor da entrada.");
      const inputs = [];
      for (const [idx, l] of lines.entries()) {
        const v = values(l.parcel, l.count);
        if (!l.cardId) return setError("Selecione o cartão.");
        if (!v) return setError("Informe o valor da parcela e a quantidade de parcelas.");
        inputs.push({
          creditor,
          paymentMethod: "CREDIT_CARD" as const,
          installmentCents: v.p,
          totalInstallments: v.n,
          paidInstallments,
          cardId: l.cardId,
          categoryId: categoryId || null,
          purchaseDate: purchaseDate || null,
          downPaymentCents: idx === 0 ? down : 0,
        });
      }
      call = debt ? updateDebtAction(debt.id, inputs[0]) : createDebtsAction(inputs);
    }
    start(async () => {
      const r = await call;
      if (!r.ok) return setError(r.error ?? "Não foi possível concluir.");
      onSaved();
    });
  }

  const plain = values(parcel, count);
  const lastDue = plain && firstDue ? dueDateFor(addMonths(firstDue.slice(0, 7), plain.n - 1), Number(firstDue.slice(8, 10))) : null;
  const down = mode === "CARD_DOWN" ? (parseBRLToCents(downPayment || "0") ?? 0) : 0;
  const cardsTotal = lines.reduce((s, l) => s + (values(l.parcel, l.count)?.total ?? 0), 0);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? "Editar dívida" : "Nova dívida"}
      description="As parcelas pendentes são refeitas com os novos dados."
      footer={
        <Button onClick={submit} disabled={pending}>
          Salvar
        </Button>
      }
    >
      <div className="space-y-4">
        <div className="space-y-1">
          <Label>Como está sendo pago</Label>
          <Segmented
            className="w-full"
            value={mode}
            onChange={setMode}
            options={[
              { value: "BOLETO", label: "Boleto" },
              { value: "PIX", label: "PIX" },
              { value: "CARD", label: "Cartão" },
              { value: "CARD_DOWN", label: "Cartão + entrada" },
            ]}
          />
          {mode === "PIX" && (
            <p className="text-xs text-muted-foreground">Para valores emprestados de amigos ou familiares. Pagando de uma vez, use 1 parcela.</p>
          )}
        </div>

        <div className="space-y-1">
          <Label>{mode === "PIX" ? "Quem emprestou" : "Credor"}</Label>
          <Input value={creditor} onChange={(e) => setCreditor(e.target.value)} placeholder={mode === "PIX" ? "Ex.: Maria, Tio João" : "Ex.: Banco X, Loja Y"} />
        </div>

        <div className="space-y-1">
          <Label>Categoria (opcional)</Label>
          <OptionPicker
            title="Selecionar categoria"
            options={categories.map((c) => ({ id: c.id, label: c.name, hint: GROUP_LABEL[c.group] }))}
            value={categoryId}
            placeholder="Selecionar categoria"
            clearLabel="Sem categoria"
            onChange={setCategoryId}
          />
          <p className="text-xs text-muted-foreground">Define para onde vai o gasto no painel (lazer, mercado, equipamentos...).</p>
        </div>

        {!isCard && (
          <div className="grid grid-cols-2 items-end gap-3">
            <div className="space-y-1">
              <Label>Valor da parcela (R$)</Label>
              <Input inputMode="decimal" value={parcel} onChange={(e) => setParcel(e.target.value)} placeholder="0,00" />
            </div>
            <div className="space-y-1">
              <Label>Parcelas</Label>
              <Input inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value)} placeholder="Ex.: 10" />
            </div>
            <div className="space-y-1">
              <Label>1º vencimento</Label>
              <Input type="date" value={firstDue} onChange={(e) => setFirstDue(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Já pagas</Label>
              <Input inputMode="numeric" value={paid} onChange={(e) => setPaid(e.target.value)} />
            </div>
            {plain && (
              <p className="col-span-2 text-xs text-muted-foreground">
                {plain.n}x de {formatBRL(plain.p)} = {formatBRL(plain.total)} no total.
                {lastDue && plain.n > 1 && <> Última parcela vence em {dateBR(lastDue)}.</>}
              </p>
            )}
          </div>
        )}

        {isCard && (
          <div className="space-y-4">
            {cards.length === 0 && (
              <p className="rounded-xl bg-life/10 p-3 text-sm text-muted-foreground">Cadastre um cartão em Cartões para usar esta opção.</p>
            )}

            <div className="grid grid-cols-2 items-end gap-3">
              <div className="space-y-1">
                <Label>Data da compra{editing ? " (opcional)" : ""}</Label>
                <Input type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} />
              </div>
              {mode === "CARD_DOWN" ? (
                <div className="space-y-1">
                  <Label>Entrada em dinheiro (R$)</Label>
                  <Input inputMode="decimal" value={downPayment} onChange={(e) => setDownPayment(e.target.value)} placeholder="0,00" />
                </div>
              ) : (
                <span />
              )}
              <div className="space-y-1">
                <Label>Já pagas</Label>
                <Input inputMode="numeric" value={paid} onChange={(e) => setPaid(e.target.value)} />
              </div>
            </div>

            {lines.map((l, idx) => {
              const card = cards.find((c) => c.id === l.cardId);
              const v = values(l.parcel, l.count);
              const first = card ? (purchaseDate ? invoiceCompetence(purchaseDate, card.closingDay) : debt?.startCompetence) : undefined;
              const firstDueDate = card && first ? invoiceDueDate(first, card.closingDay, card.dueDay) : null;
              return (
                <div key={l.key} className="space-y-3 rounded-xl border p-3">
                  <div className="flex items-center justify-between gap-2">
                    <Label>{lines.length > 1 ? `Cartão ${idx + 1}` : "Cartão"}</Label>
                    {lines.length > 1 && !editing && (
                      <button
                        type="button"
                        aria-label="Remover cartão"
                        className="rounded-lg p-1 text-muted-foreground hover:bg-accent"
                        onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                  <OptionPicker
                    title="Selecionar cartão"
                    options={cards.map((c) => ({
                      id: c.id,
                      label: c.name,
                      hint: lines.some((x) => x.key !== l.key && x.cardId === c.id) ? "já usado nesta dívida" : `livre ${formatBRL(c.availableCents)}`,
                      disabled: lines.some((x) => x.key !== l.key && x.cardId === c.id),
                    }))}
                    value={l.cardId}
                    placeholder="Selecionar cartão"
                    onChange={(id) => setLine(l.key, { cardId: id })}
                  />
                  <div className="grid grid-cols-2 items-end gap-3">
                    <div className="space-y-1">
                      <Label>Valor da parcela (R$)</Label>
                      <Input inputMode="decimal" value={l.parcel} onChange={(e) => setLine(l.key, { parcel: e.target.value })} placeholder="0,00" />
                    </div>
                    <div className="space-y-1">
                      <Label>Parcelas</Label>
                      <Input inputMode="numeric" value={l.count} onChange={(e) => setLine(l.key, { count: e.target.value })} placeholder="Ex.: 10" />
                    </div>
                  </div>
                  {v && (
                    <p className="text-xs text-muted-foreground">
                      {v.n}x de {formatBRL(v.p)} = {formatBRL(v.total)} no total.{" "}
                      {first && firstDueDate && (
                        <>
                          1ª parcela na fatura de {competenceLabel(first)}, vence em {dateBR(firstDueDate)}.
                        </>
                      )}
                      {card && v.total > card.availableCents && (
                        <strong className="text-destructive"> Passa do limite livre de {formatBRL(card.availableCents)}.</strong>
                      )}
                    </p>
                  )}
                </div>
              );
            })}

            {!editing && cards.length > lines.length && (
              <Button type="button" variant="outline" className="w-full" onClick={addLine}>
                <Plus className="mr-1 h-4 w-4" /> Dividir em outro cartão
              </Button>
            )}

            {mode === "CARD_DOWN" && down > 0 && cardsTotal > 0 && (
              <p className="text-xs text-muted-foreground">
                Compra de {formatBRL(down + cardsTotal)}: {formatBRL(down)} em dinheiro na entrada e {formatBRL(cardsTotal)} parcelados no cartão.
              </p>
            )}
          </div>
        )}

        {error && <p className="text-sm text-destructive">{error}</p>}
      </div>
    </Modal>
  );
}
