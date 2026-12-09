"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { competenceLabel } from "@/lib/competence";
import { planInstallments, type PlannerInput, type PlannerReason } from "@/lib/engines/installment-planner-engine";
import { formatBRL, parseBRLToCents } from "@/lib/money";

const REASON: Record<PlannerReason, string> = {
  NO_RESERVE: "Você ainda não tem uma meta de Reserva de Emergência. Crie uma em Metas para liberar o planejamento.",
  RESERVE_BELOW_FLOOR: "A reserva de emergência está abaixo do mínimo de cobertura e, no ritmo do aporte planejado, não chega lá nos próximos 24 meses.",
  NO_CAPACITY: "Hoje não sobra folga: as parcelas vigentes, as contas fixas e a margem de segurança ocupam toda a capacidade.",
  CARD_LIMIT: "O valor passa do limite disponível no cartão.",
  NO_VIABLE_PLAN: "Essa compra não cabe em nenhum mês dos próximos 24 meses com as regras de segurança. Tente um valor menor ou mais parcelas.",
};

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Planejador "Quando e quanto posso parcelar?" (RN15): diagnóstico automático e simulação de compra. */
export function InstallmentPlanner({ input, bare = false }: { input: PlannerInput; bare?: boolean }) {
  const [total, setTotal] = useState("");
  const [parcels, setParcels] = useState("");
  const [parcelValue, setParcelValue] = useState("");

  const priceCents = parseBRLToCents(total);
  const n = parcels.trim() ? Number(parcels) : undefined;
  const validN = n === undefined || (Number.isInteger(n) && n >= 1 && n <= 24);
  // Com juros: informe o valor da parcela cobrada; o total a pagar passa a ser parcela × nº de parcelas.
  const parcelCents = parseBRLToCents(parcelValue);
  const withInterest = !!(priceCents && priceCents > 0 && parcelCents && parcelCents > 0 && n && validN);
  const totalCents = withInterest ? (parcelCents as number) * (n as number) : priceCents;
  const interestCents = withInterest ? Math.max(0, (totalCents as number) - (priceCents as number)) : 0;
  const interestPct = withInterest && priceCents ? (interestCents / priceCents) * 100 : 0;
  const purchase = totalCents && totalCents > 0 && validN ? { totalCents, installments: n } : undefined;
  const r = planInstallments(input, purchase);

  const cardLimited = r.ok && input.cardAvailableCents !== null && r.maxTotalCents >= input.cardAvailableCents && r.maxInstallmentCents * r.basisInstallments > input.cardAvailableCents;

  const body = (
    <>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label htmlFor="pl-total">Valor da compra</Label>
            <Input id="pl-total" inputMode="decimal" placeholder="Opcional" value={total} onChange={(e) => setTotal(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="pl-n">Parcelas</Label>
            <Input id="pl-n" inputMode="numeric" placeholder="Opcional" value={parcels} onChange={(e) => setParcels(e.target.value)} />
            {!validN && <p className="text-xs text-destructive">Use de 1 a 24 parcelas.</p>}
          </div>
          <div className="col-span-2 space-y-1">
            <Label htmlFor="pl-parcela">Valor da parcela, se houver juros</Label>
            <Input id="pl-parcela" inputMode="decimal" placeholder="Opcional. Ex.: 330,00" value={parcelValue} onChange={(e) => setParcelValue(e.target.value)} />
            {parcelValue.trim() && !n && <p className="text-xs text-muted-foreground">Informe também o número de parcelas.</p>}
            {withInterest && (
              <p className="text-xs text-muted-foreground">
                {n}x de {formatBRL(parcelCents as number)} = {formatBRL(totalCents as number)} no total.{" "}
                {interestCents > 0 ? `Juros de ${formatBRL(interestCents)} (${interestPct.toFixed(1).replace(".", ",")}% sobre o valor da compra).` : "Sem juros."}
              </p>
            )}
          </div>
        </div>

        {!r.ok ? (
          <div className="rounded-lg border border-life/60 bg-life/10 p-3 text-sm">
            <p className="font-medium">Ainda não é um bom momento para parcelar.</p>
            <p className="mt-1 text-muted-foreground">{r.reason ? REASON[r.reason] : ""}</p>
            {r.reserveReadyCompetence && !r.reserveOkNow && (
              <p className="mt-1 text-muted-foreground">A reserva chega ao mínimo em {cap(competenceLabel(r.reserveReadyCompetence))}.</p>
            )}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
              <div>
                <p className="text-xs text-muted-foreground">Início seguro</p>
                <p className="text-base font-semibold text-primary">{cap(competenceLabel(r.startCompetence as string))}</p>
                <p className="text-xs text-muted-foreground">{r.reserveOkNow ? "reserva no mínimo" : "quando a reserva atinge o mínimo"}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Cabe por mês em parcelas</p>
                <p className="text-base font-semibold">{formatBRL(r.maxInstallmentCents)}</p>
                <p className="text-xs text-muted-foreground">folga mensal já descontadas as parcelas vigentes</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Total máximo</p>
                <p className="text-base font-semibold">{formatBRL(r.maxTotalCents)}</p>
                <p className="text-xs text-muted-foreground">
                  {input.cardAvailableCents === null
                    ? "sem cartão cadastrado: vale parcela × nº de parcelas"
                    : cardLimited
                      ? `travado pelo limite livre do cartão (${formatBRL(input.cardAvailableCents)})`
                      : "parcela × nº de parcelas"}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">{purchase ? "Melhor opção" : "Menor nº de parcelas"}</p>
                <p className="text-base font-semibold">{r.recommendedInstallments ? `${r.recommendedInstallments}x` : "—"}</p>
                {r.installmentCents && <p className="text-xs text-muted-foreground">parcelas de {formatBRL(r.installmentCents)}</p>}
              </div>
            </div>

            <div>
              <p className="mb-1 text-xs text-muted-foreground">Opções a partir de {cap(competenceLabel(r.startCompetence as string))}</p>
              <div className="grid grid-cols-2 gap-2">
                {r.grid.map((g) => {
                  const byCard = g.maxInstallmentCents * g.n > g.maxTotalCents;
                  const parcel = Math.min(g.maxInstallmentCents, Math.floor(g.maxTotalCents / g.n));
                  return (
                    <div key={g.n} className="rounded-lg border p-2 text-sm">
                      <p className="font-medium">{g.n}x de até {formatBRL(parcel)}</p>
                      <p className="text-xs text-muted-foreground">total até {formatBRL(g.maxTotalCents)}</p>
                      <p className={`text-xs ${byCard ? "text-life" : "text-muted-foreground"}`}>{byCard ? "limitado pelo cartão" : "limitado pelo orçamento"}</p>
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        )}
        <details className="rounded-lg border p-3 text-xs text-muted-foreground">
          <summary className="cursor-pointer text-sm font-semibold text-foreground">De onde vêm esses valores?</summary>
          <ul className="mt-2 list-disc space-y-1 pl-4">
            <li>
              Teto de comprometimento: {input.maxCommitmentPct}% da renda alocável ({formatBRL(input.allocableCents)}) = {formatBRL(Math.floor((input.allocableCents * input.maxCommitmentPct) / 100))} por mês, menos as parcelas que você já tem naquele mês.
            </li>
            <li>
              Sobra do mês: renda alocável − contas fixas ({formatBRL(input.fixedMonthlyCents)}) − gasto variável médio ({formatBRL(input.variableAvgCents)}) − margem de segurança ({formatBRL(input.marginCents)}) − parcelas vigentes.
            </li>
            <li>A parcela que cabe é o menor desses dois números, e precisa valer em todos os meses do parcelamento.</li>
            <li>
              O total ainda é limitado pelo limite livre do cartão
              {input.cardAvailableCents === null ? " (nenhum cartão cadastrado)" : ` (${formatBRL(input.cardAvailableCents)})`}. Por isso a parcela exibida pode ser menor que a folga mensal.
            </li>
            <li>O início só é liberado quando a reserva de emergência está no mínimo de cobertura.</li>
          </ul>
        </details>
    </>
  );
  if (bare) return <div className="space-y-4">{body}</div>;
  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-base">Quando e quanto posso parcelar?</CardTitle></CardHeader>
      <CardContent className="space-y-4">{body}</CardContent>
    </Card>
  );
}

/** Resumo do planejador no Início; "Ver detalhes ou simular compra" abre o planejador completo. */
export function InstallmentPlannerSummary({ input }: { input: PlannerInput }) {
  const [open, setOpen] = useState(false);
  const r = planInstallments(input);
  return (
    <Card className="h-full">
      <CardHeader className="pb-2"><CardTitle className="text-base">Quando e quanto posso parcelar?</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        {r.ok ? (
          <div className="flex flex-wrap justify-between gap-x-4 gap-y-2">
            <div className="shrink-0">
              <p className="text-xs text-muted-foreground">Quando</p>
              <p className="text-lg font-extrabold">{cap(competenceLabel(r.startCompetence as string)).replace(" de ", "/")}</p>
            </div>
            <div className="shrink-0">
              <p className="text-xs text-muted-foreground">Até</p>
              <p className="text-lg font-extrabold">{formatBRL(r.maxTotalCents).replace(/,\d\d$/, "")}</p>
            </div>
            <div className="shrink-0">
              <p className="text-xs text-muted-foreground">Parcela máx.</p>
              <p className="text-lg font-extrabold">{formatBRL(r.maxInstallmentCents).replace(/,\d\d$/, "")}</p>
            </div>
          </div>
        ) : (
          <p className="rounded-xl bg-life/10 p-3 text-sm text-muted-foreground">{r.reason ? REASON[r.reason] : ""}</p>
        )}
        <Button variant="outline" className="w-full" onClick={() => setOpen(true)}>
          Ver detalhes ou simular compra
        </Button>
        <Modal open={open} onClose={() => setOpen(false)} title="Quando e quanto posso parcelar?">
          <InstallmentPlanner input={input} bare />
        </Modal>
      </CardContent>
    </Card>
  );
}
