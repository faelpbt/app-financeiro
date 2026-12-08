"use client";

import { useState } from "react";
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
export function InstallmentPlanner({ input }: { input: PlannerInput }) {
  const [total, setTotal] = useState("");
  const [parcels, setParcels] = useState("");

  const totalCents = parseBRLToCents(total);
  const n = parcels.trim() ? Number(parcels) : undefined;
  const validN = n === undefined || (Number.isInteger(n) && n >= 1 && n <= 24);
  const purchase = totalCents && totalCents > 0 && validN ? { totalCents, installments: n } : undefined;
  const r = planInstallments(input, purchase);

  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-base">Quando e quanto posso parcelar?</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="pl-total">Valor da compra (opcional)</Label>
            <Input id="pl-total" inputMode="decimal" placeholder="Deixe vazio para o diagnóstico" value={total} onChange={(e) => setTotal(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="pl-n">Parcelas (opcional)</Label>
            <Input id="pl-n" inputMode="numeric" placeholder="Vazio = a menor viável" value={parcels} onChange={(e) => setParcels(e.target.value)} />
            {!validN && <p className="text-xs text-destructive">Use de 1 a 24 parcelas.</p>}
          </div>
        </div>

        {!r.ok ? (
          <div className="rounded-lg border border-amber-400 bg-amber-50 p-3 text-sm">
            <p className="font-medium">Ainda não é um bom momento para parcelar.</p>
            <p className="mt-1 text-muted-foreground">{r.reason ? REASON[r.reason] : ""}</p>
            {r.reserveReadyCompetence && !r.reserveOkNow && (
              <p className="mt-1 text-muted-foreground">A reserva chega ao mínimo em {cap(competenceLabel(r.reserveReadyCompetence))}.</p>
            )}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
              <div>
                <p className="text-xs text-muted-foreground">Início seguro</p>
                <p className="text-lg font-semibold text-primary">{cap(competenceLabel(r.startCompetence as string))}</p>
                <p className="text-xs text-muted-foreground">{r.reserveOkNow ? "reserva no mínimo" : "quando a reserva atinge o mínimo"}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Parcela máxima ({r.basisInstallments}x)</p>
                <p className="text-lg font-semibold">{formatBRL(r.maxInstallmentCents)}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Total máximo</p>
                <p className="text-lg font-semibold">{formatBRL(r.maxTotalCents)}</p>
                <p className="text-xs text-muted-foreground">
                  {input.cardAvailableCents === null ? "sem cartão cadastrado" : `limite do cartão ${formatBRL(input.cardAvailableCents)}`}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">{purchase ? "Melhor opção" : "Menor nº de parcelas"}</p>
                <p className="text-lg font-semibold">{r.recommendedInstallments ? `${r.recommendedInstallments}x` : "—"}</p>
                {r.installmentCents && <p className="text-xs text-muted-foreground">parcelas de {formatBRL(r.installmentCents)}</p>}
              </div>
            </div>

            <div>
              <p className="mb-1 text-xs text-muted-foreground">Opções a partir de {cap(competenceLabel(r.startCompetence as string))}</p>
              <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
                {r.grid.map((g) => (
                  <div key={g.n} className="rounded-lg border p-2 text-sm">
                    <p className="font-medium">{g.n}x de até {formatBRL(g.maxInstallmentCents)}</p>
                    <p className="text-xs text-muted-foreground">total até {formatBRL(g.maxTotalCents)}</p>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}
        <p className="text-xs text-muted-foreground">
          Respeita o teto de {input.maxCommitmentPct}% da renda alocável, a margem mínima de segurança e a reserva de emergência.
        </p>
      </CardContent>
    </Card>
  );
}
