"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Camera, Loader2, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Modal } from "@/components/ui/modal";
import { RECEIPT_ACCEPT, validateReceiptFile } from "@/lib/receipt";
import { grantReceiptConsentAction, readReceiptAction } from "@/server/receipt";
import { todayBelem } from "@/lib/competence";
import { buildCardPurchase, invoiceCompetence } from "@/lib/engines/card-engine";
import { competenceLabel } from "@/lib/competence";
import { formatBRL, parseBRLToCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import { createCardPurchaseAction } from "@/server/cards";
import { createTransactionAction } from "@/server/transactions";

export interface CategoryOption {
  id: string;
  name: string;
  defaultBudgetGroup: "TITHE" | "NEEDS" | "LIFESTYLE" | "GOALS";
}

export interface GoalOption {
  id: string;
  title: string;
}

export interface CardOption {
  id: string;
  name: string;
  closingDay: number;
}

const METHODS = [
  { value: "PIX", label: "Pix" },
  { value: "DEBIT", label: "Débito" },
  { value: "CASH", label: "Dinheiro" },
  { value: "CREDIT_CARD", label: "Cartão" },
] as const;
type Method = (typeof METHODS)[number]["value"];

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

/** Botão flutuante (FAB) + lançamento rápido: valor, categoria e pagamento (RF03). */
export function QuickAdd({ categories, cards = [], goals = [], receiptConsent = false }: { categories: CategoryOption[]; cards?: CardOption[]; goals?: GoalOption[]; receiptConsent?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const [type, setType] = useState<"EXPENSE" | "INCOME">("EXPENSE");
  const [amount, setAmount] = useState("");
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [method, setMethod] = useState<Method>("PIX");
  const [cardId, setCardId] = useState<string | null>(null);
  const [installments, setInstallments] = useState("1");
  const [amountMode, setAmountMode] = useState<"TOTAL" | "INSTALLMENT">("TOTAL");
  const [source, setSource] = useState<"FIXED_SALARY" | "EXTRA_INCOME">("EXTRA_INCOME");
  const [showMore, setShowMore] = useState(false);
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [paid, setPaid] = useState(true);
  const [incideDizimo, setIncideDizimo] = useState(true);
  const [directGoalId, setDirectGoalId] = useState<string | null>(null);
  const [directAmount, setDirectAmount] = useState("");

  const fileRef = useRef<HTMLInputElement>(null);
  const [consent, setConsent] = useState(receiptConsent);
  const [askConsent, setAskConsent] = useState(false);
  const [reading, setReading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  function pickReceipt() {
    setError(null);
    if (!consent) return setAskConsent(true);
    fileRef.current?.click();
  }

  async function acceptConsent() {
    const res = await grantReceiptConsentAction();
    if (!res.ok) return setError(res.error);
    setConsent(true);
    setAskConsent(false);
    fileRef.current?.click();
  }

  async function onReceiptFile(file: File | undefined) {
    if (!file) return;
    const invalid = validateReceiptFile(file);
    if (invalid) return setError(invalid);
    setError(null);
    setNotice(null);
    setReading(true);
    const fd = new FormData();
    fd.append("file", file);
    const res = await readReceiptAction(fd).catch(() => null);
    setReading(false);
    if (!res) return setError("Não consegui ler o comprovante. Preencha os dados manualmente.");
    if (!res.ok) return setError(res.error);
    const d = res.data;
    setType("EXPENSE");
    if (d.amountCents) setAmount((d.amountCents / 100).toFixed(2).replace(".", ","));
    if (d.merchant) setTitle(d.merchant);
    if (d.date) setDate(d.date);
    if (d.method && (d.method !== "CREDIT_CARD" || cards.length > 0)) setMethod(d.method);
    if (d.categoryId && categories.some((c) => c.id === d.categoryId)) setCategoryId(d.categoryId);
    setShowMore(true);
    setNotice("Dados lidos do comprovante. Confira tudo antes de salvar.");
  }

  const expenseCategories = categories.filter((c) => c.defaultBudgetGroup !== "TITHE");

  function openSheet() {
    setError(null);
    setDate(todayBelem());
    setOpen(true);
  }

  function reset() {
    setAmount("");
    setInstallments("1");
    setAmountMode("TOTAL");
    setCategoryId(null);
    setTitle("");
    setPaid(true);
    setShowMore(false);
    setDirectGoalId(null);
    setDirectAmount("");
    setNotice(null);
  }

  function save() {
    setError(null);
    const amountCents = parseBRLToCents(amount);
    if (!amountCents || amountCents <= 0) return setError("Informe o valor.");
    const categoryName = expenseCategories.find((c) => c.id === categoryId)?.name;
    const finalTitle =
      title.trim() ||
      (type === "INCOME" ? (source === "FIXED_SALARY" ? "Salário" : "Renda extra") : (categoryName ?? "Despesa"));

    const netCents = amountCents - (incideDizimo ? Math.round((amountCents * 10) / 100) : 0);
    let directToGoal: { goalId: string; amountCents: number } | undefined;
    if (type === "INCOME" && source === "EXTRA_INCOME" && paid && directGoalId) {
      const direct = directAmount.trim() ? parseBRLToCents(directAmount) : netCents;
      if (!direct || direct <= 0) return setError("Informe o valor a direcionar.");
      if (direct > netCents) return setError(`O valor direcionado passa do líquido (${formatBRL(netCents)}).`);
      directToGoal = { goalId: directGoalId, amountCents: direct };
    }

    const isCard = type === "EXPENSE" && method === "CREDIT_CARD";
    if (isCard && !(cardId ?? cards[0]?.id)) return setError("Cadastre um cartão em Cartões antes de lançar.");

    startTransition(async () => {
      if (isCard) {
        const res = await createCardPurchaseAction({
          cardId: (cardId ?? cards[0]?.id) as string,
          title: finalTitle,
          categoryId,
          purchaseDate: date || todayBelem(),
          installments: Math.max(1, Math.floor(Number(installments) || 1)),
          amountMode: Number(installments) > 1 ? amountMode : "TOTAL",
          amountCents,
          paid: false,
        });
        if (!res.ok) return setError(res.error);
        reset();
        setOpen(false);
        router.refresh();
        return;
      }
      const result = await createTransactionAction({
        type,
        title: finalTitle,
        amountCents,
        categoryId: type === "EXPENSE" ? categoryId : null,
        paymentMethod: method === "CREDIT_CARD" ? "PIX" : method,
        dueDate: date || todayBelem(),
        paid,
        incomeSource: type === "INCOME" ? source : undefined,
        incideDizimo: type === "INCOME" ? incideDizimo : undefined,
        directToGoal,
      });
      if (!result.ok) return setError(result.error);
      reset();
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <>
      <button
        type="button"
        onClick={openSheet}
        aria-label="Novo lançamento"
        className="fixed bottom-24 right-4 z-30 flex h-14 w-14 items-center justify-center rounded-2xl bg-coral text-white shadow-[0_8px_20px_rgb(224_72_59/0.4)] hover:bg-coral/90 md:bottom-8 md:right-8"
      >
        <Plus className="h-6 w-6" />
      </button>

      <Modal
        open={askConsent}
        onClose={() => setAskConsent(false)}
        title="Enviar comprovante para leitura?"
        description="Para ler o comprovante, a imagem ou o PDF é enviado à Gemini API (Google) e processado só em memória. O app não guarda o arquivo."
        footer={
          <>
            <Button type="button" variant="outline" onClick={() => setAskConsent(false)}>Agora não</Button>
            <Button type="button" onClick={() => void acceptConsent()}>Autorizar e escolher arquivo</Button>
          </>
        }
      >
        <p className="text-sm text-muted-foreground">Você confere os dados antes de salvar. Se a leitura falhar, é só preencher manualmente.</p>
      </Modal>

      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 duration-200 animate-in fade-in md:items-center" onClick={() => setOpen(false)}>
          <div
            className="max-h-[92vh] w-full max-w-md space-y-4 overflow-y-auto rounded-t-2xl bg-card p-5 md:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex gap-2">
                <Chip active={type === "EXPENSE"} onClick={() => setType("EXPENSE")}>Despesa</Chip>
                <Chip active={type === "INCOME"} onClick={() => { setType("INCOME"); if (method === "CREDIT_CARD") setMethod("PIX"); }}>Receita</Chip>
              </div>
              <button type="button" onClick={() => setOpen(false)} aria-label="Fechar" className="rounded-md p-1 hover:bg-accent">
                <X className="h-5 w-5" />
              </button>
            </div>

            {type === "EXPENSE" && (
              <>
                <input ref={fileRef} type="file" accept={RECEIPT_ACCEPT} className="hidden" onChange={(e) => { void onReceiptFile(e.target.files?.[0]); e.target.value = ""; }} />
                <Button type="button" variant="outline" className="w-full" onClick={pickReceipt} disabled={reading}>
                  {reading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
                  {reading ? "Lendo comprovante..." : "Ler comprovante (foto ou PDF)"}
                </Button>
                {notice && <p className="rounded-lg border border-mint/50 bg-mint/10 px-3 py-2 text-sm">{notice}</p>}
              </>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="qa-amount">Valor</Label>
              <Input
                id="qa-amount"
                autoFocus
                inputMode="decimal"
                placeholder="0,00"
                className="h-12 text-lg"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>

            {type === "EXPENSE" ? (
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
            ) : (
              <div className="space-y-1.5">
                <Label>Origem</Label>
                <div className="flex gap-2">
                  <Chip active={source === "FIXED_SALARY"} onClick={() => setSource("FIXED_SALARY")}>Salário</Chip>
                  <Chip active={source === "EXTRA_INCOME"} onClick={() => setSource("EXTRA_INCOME")}>Renda extra</Chip>
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <Label>{type === "EXPENSE" ? "Pagamento" : "Recebido por"}</Label>
              <div className="flex gap-2">
                {METHODS.filter((m) => type === "EXPENSE" || m.value !== "CREDIT_CARD").map((m) => (
                  <Chip key={m.value} active={method === m.value} onClick={() => setMethod(m.value)}>
                    {m.label}
                  </Chip>
                ))}
              </div>
            </div>

            {type === "EXPENSE" && method === "CREDIT_CARD" && (
              <div className="space-y-3 rounded-md border p-3">
                {cards.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Nenhum cartão cadastrado. Cadastre em Cartões.</p>
                ) : (
                  <>
                    <div className="flex flex-wrap gap-2">
                      {cards.map((c) => (
                        <Chip key={c.id} active={(cardId ?? cards[0].id) === c.id} onClick={() => setCardId(c.id)}>
                          {c.name}
                        </Chip>
                      ))}
                    </div>
                    <div className="flex items-end gap-3">
                      <div className="w-24 space-y-1.5">
                        <Label htmlFor="qa-inst">Parcelas</Label>
                        <Input id="qa-inst" type="number" min={1} max={60} value={installments} onChange={(e) => setInstallments(e.target.value)} />
                      </div>
                      {Number(installments) > 1 && (
                        <div className="flex gap-2">
                          <Chip active={amountMode === "TOTAL"} onClick={() => setAmountMode("TOTAL")}>Valor total</Chip>
                          <Chip active={amountMode === "INSTALLMENT"} onClick={() => setAmountMode("INSTALLMENT")}>Valor da parcela</Chip>
                        </div>
                      )}
                    </div>
                    <CardPreview
                      card={cards.find((c) => c.id === (cardId ?? cards[0].id)) ?? cards[0]}
                      date={date || todayBelem()}
                      installments={Math.max(1, Math.floor(Number(installments) || 1))}
                      amountMode={amountMode}
                      amountCents={parseBRLToCents(amount) ?? 0}
                    />
                  </>
                )}
              </div>
            )}

            {type === "INCOME" && (
              <label className="flex items-center gap-2 rounded-md border p-3 text-sm">
                <input type="checkbox" checked={incideDizimo} onChange={(e) => setIncideDizimo(e.target.checked)} />
                <span>
                  Calcular dízimo (10%)
                  {incideDizimo && (parseBRLToCents(amount) ?? 0) > 0 && (
                    <span className="text-muted-foreground">
                      {" "}
                      — {formatBRL(Math.round(((parseBRLToCents(amount) ?? 0) * 10) / 100))}
                    </span>
                  )}
                </span>
              </label>
            )}

            {type === "INCOME" && source === "EXTRA_INCOME" && paid && goals.length > 0 && (
              <div className="space-y-2 rounded-md border p-3">
                <Label>Direcionar para uma meta?</Label>
                <div className="flex flex-wrap gap-2">
                  {goals.map((g) => (
                    <Chip key={g.id} active={directGoalId === g.id} onClick={() => setDirectGoalId(directGoalId === g.id ? null : g.id)}>
                      {g.title}
                    </Chip>
                  ))}
                </div>
                {directGoalId && (
                  <div className="space-y-1">
                    <Input
                      inputMode="decimal"
                      aria-label="Valor a direcionar"
                      placeholder={(() => {
                        const a = parseBRLToCents(amount) ?? 0;
                        return centsPlaceholder(a - (incideDizimo ? Math.round((a * 10) / 100) : 0));
                      })()}
                      value={directAmount}
                      onChange={(e) => setDirectAmount(e.target.value)}
                    />
                    <p className="text-xs text-muted-foreground">Em branco = todo o valor líquido (já descontado o dízimo).</p>
                  </div>
                )}
              </div>
            )}

            <button type="button" className="text-sm text-muted-foreground underline-offset-4 hover:underline" onClick={() => setShowMore(!showMore)}>
              {showMore ? "Menos opções" : "Mais opções"}
            </button>

            {showMore && (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="qa-title">Título</Label>
                  <Input id="qa-title" value={title} onChange={(e) => setTitle(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="qa-date">Data</Label>
                  <Input id="qa-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={paid} onChange={(e) => setPaid(e.target.checked)} />
                  {type === "EXPENSE" ? "Já foi pago" : "Já foi recebido"}
                </label>
              </div>
            )}

            {type === "INCOME" && source === "EXTRA_INCOME" && (
              <p className="text-xs text-muted-foreground">
                Renda extra não altera os tetos do 50/30/20: o valor líquido fica como caixa extra.
              </p>
            )}

            {error && <p className="text-sm text-destructive">{error}</p>}

            <Button type="button" className="w-full" size="lg" onClick={save} disabled={pending}>
              {pending ? "Salvando..." : "Salvar"}
            </Button>
          </div>
        </div>
      )}
    </>
  );
}

function centsPlaceholder(cents: number) {
  return cents > 0 ? (cents / 100).toFixed(2).replace(".", ",") : "0,00";
}

function CardPreview({
  card,
  date,
  installments,
  amountMode,
  amountCents,
}: {
  card: CardOption;
  date: string;
  installments: number;
  amountMode: "TOTAL" | "INSTALLMENT";
  amountCents: number;
}) {
  const first = invoiceCompetence(date, card.closingDay);
  const raw = competenceLabel(first);
  const label = raw.charAt(0).toUpperCase() + raw.slice(1);
  if (amountCents <= 0) return <p className="text-xs text-muted-foreground">Entra na fatura de {label}.</p>;
  const drafts = buildCardPurchase({
    title: "",
    purchaseDate: date,
    closingDay: card.closingDay,
    cardId: card.id,
    categoryId: null,
    budgetGroup: "NEEDS",
    installments,
    ...(amountMode === "TOTAL" || installments === 1 ? { totalCents: amountCents } : { installmentCents: amountCents }),
  });
  const total = drafts.reduce((a, d) => a + d.amountCents, 0);
  return (
    <p className="text-xs text-muted-foreground">
      {installments > 1
        ? `${installments}x de ${formatBRL(drafts[0].amountCents)} (total ${formatBRL(total)}), da fatura de ${label} até ${competenceLabel(drafts[drafts.length - 1].competence)}.`
        : `Entra na fatura de ${label}.`}
    </p>
  );
}
