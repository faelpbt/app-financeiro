"use client";

import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Modal } from "@/components/ui/modal";
import { simulateSpend, type Forecast } from "@/lib/engines/forecast-engine";
import { formatBRL, parseBRLToCents } from "@/lib/money";

function Segment({ pct, color }: { pct: number; color: string }) {
  return pct > 0 ? <div className="h-full" style={{ width: `${pct}%`, backgroundColor: color }} /> : null;
}

/** Termômetro de fechamento do mês (renda alocável) + simulador "Vai faltar dinheiro?" (RN14). */
export function ClosingForecast({ forecast }: { forecast: Forecast }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const f = forecast;
  const base = Math.max(1, f.allocableCents);
  const pct = (v: number) => Math.max(0, Math.min(100, (v / base) * 100));
  const paidPct = pct(f.paidCents);
  const pendingPct = Math.min(pct(f.pendingCents), 100 - paidPct);
  const variablePct = Math.min(pct(f.variableRemainingCents), 100 - paidPct - pendingPct);
  const negative = f.projectedCents < 0;
  const tight = !negative && f.projectedCents < f.marginCents;
  const tone = negative ? "text-destructive" : tight ? "text-amber-600" : "text-primary";

  const spend = parseBRLToCents(value);
  const sim = spend !== null && spend > 0 ? simulateSpend(f, spend) : null;

  return (
    <>
      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-base">Fechamento do mês</CardTitle>
          <Button variant="outline" size="sm" onClick={() => setOpen(true)}>Vai faltar dinheiro?</Button>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex h-3 overflow-hidden rounded-full bg-muted">
            <Segment pct={paidPct} color="#dc2626" />
            <Segment pct={pendingPct} color="#f59e0b" />
            <Segment pct={variablePct} color="#94a3b8" />
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span><span className="mr-1 inline-block size-2 rounded-full bg-[#dc2626]" />Pago {formatBRL(f.paidCents)}</span>
            <span><span className="mr-1 inline-block size-2 rounded-full bg-[#f59e0b]" />A vencer {formatBRL(f.pendingCents)}</span>
            <span><span className="mr-1 inline-block size-2 rounded-full bg-[#94a3b8]" />Gasto variável previsto {formatBRL(f.variableRemainingCents)}</span>
          </div>
          <div className="grid grid-cols-2 gap-3 text-sm md:grid-cols-3">
            <div>
              <p className="text-xs text-muted-foreground">Saldo projetado no fechamento</p>
              <p className={`text-lg font-semibold ${tone}`}>{formatBRL(f.projectedCents)}</p>
              <p className="text-xs text-muted-foreground">de {formatBRL(f.allocableCents)} de renda alocável</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Ainda dá para gastar com segurança</p>
              <p className="text-lg font-semibold">{formatBRL(f.safeToSpendCents)}</p>
              <p className="text-xs text-muted-foreground">margem mínima {formatBRL(f.marginCents)}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Limite seguro por dia</p>
              <p className="text-lg font-semibold">{f.daysRemaining > 0 ? formatBRL(f.dailySafeCents) : "—"}</p>
              <p className="text-xs text-muted-foreground">{f.daysRemaining > 0 ? `${f.daysRemaining} dias restantes` : "mês encerrado"}</p>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">Considera só a renda alocável; o caixa extra aparece à parte.</p>
        </CardContent>
      </Card>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Vai faltar dinheiro?"
        description="Simule um gasto à vista e veja como fica o saldo no fim do mês."
        footer={<Button variant="outline" onClick={() => setOpen(false)}>Fechar</Button>}
      >
        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="sim-valor">Valor do gasto</Label>
            <Input id="sim-valor" inputMode="decimal" placeholder="0,00" value={value} onChange={(e) => setValue(e.target.value)} autoFocus />
          </div>
          {sim ? (
            <div
              className={`rounded-lg border p-3 text-sm ${
                sim.level === "OK" ? "border-primary/40 bg-primary/5" : sim.level === "BELOW_MARGIN" ? "border-amber-400 bg-amber-50" : "border-destructive/50 bg-destructive/5"
              }`}
            >
              <p className="font-medium">
                {sim.level === "OK"
                  ? "Cabe no mês com folga."
                  : sim.level === "BELOW_MARGIN"
                    ? `Fecha o mês abaixo da margem de segurança, faltando ${formatBRL(sim.deficitCents)}.`
                    : `Vai faltar dinheiro: déficit previsto de ${formatBRL(-sim.projectedAfterCents)}.`}
              </p>
              <p className="mt-1 text-muted-foreground">
                Saldo projetado depois do gasto: {formatBRL(sim.projectedAfterCents)}. Valor máximo seguro: {formatBRL(sim.maxSafeCents)}.
              </p>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              Saldo projetado hoje: {formatBRL(f.projectedCents)} · máximo seguro: {formatBRL(f.safeToSpendCents)}.
            </p>
          )}
        </div>
      </Modal>
    </>
  );
}
