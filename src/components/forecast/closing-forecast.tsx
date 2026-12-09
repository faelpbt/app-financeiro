"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Modal } from "@/components/ui/modal";
import { simulateSpend, type Forecast } from "@/lib/engines/forecast-engine";
import { formatBRL, parseBRLToCents } from "@/lib/money";

/** Simulador "Vai faltar dinheiro?" (RN14): gasto à vista contra o saldo projetado de fechamento. */
export function SimulatorModal({ forecast, open, onClose }: { forecast: Forecast; open: boolean; onClose: () => void }) {
  const [value, setValue] = useState("");
  const f = forecast;
  const spend = parseBRLToCents(value);
  const sim = spend !== null && spend > 0 ? simulateSpend(f, spend) : null;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Vai faltar dinheiro?"
      description="Simule um gasto à vista e veja como fica o saldo no fim do mês."
      footer={<Button variant="outline" onClick={onClose}>Fechar</Button>}
    >
      <div className="space-y-3">
        <div className="space-y-1">
          <Label htmlFor="sim-valor">Valor do gasto</Label>
          <Input id="sim-valor" inputMode="decimal" placeholder="0,00" value={value} onChange={(e) => setValue(e.target.value)} autoFocus />
        </div>
        {sim ? (
          <div
            className={`rounded-xl border p-3 text-sm ${
              sim.level === "OK" ? "border-mint/40 bg-mint/10" : sim.level === "BELOW_MARGIN" ? "border-life/60 bg-life/10" : "border-coral/50 bg-coral/10"
            }`}
          >
            <p className="font-semibold">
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
  );
}
