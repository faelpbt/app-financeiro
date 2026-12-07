"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { parseBRLToCents } from "@/lib/money";
import { updateSettingsAction } from "@/server/settings";

export function SettingsForm(props: { minSafetyMarginCents: number; minEmergencyMonths: number; maxInstallmentCommitmentPct: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [margin, setMargin] = useState((props.minSafetyMarginCents / 100).toFixed(2).replace(".", ","));
  const [months, setMonths] = useState(String(props.minEmergencyMonths));
  const [pct, setPct] = useState(String(props.maxInstallmentCommitmentPct));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  function save() {
    setMsg(null);
    const cents = parseBRLToCents(margin);
    if (cents === null || cents < 0) return setMsg({ ok: false, text: "Margem de segurança inválida." });
    start(async () => {
      const r = await updateSettingsAction({
        minSafetyMarginCents: cents,
        minEmergencyMonths: Number(months),
        maxInstallmentCommitmentPct: Number(pct),
      });
      setMsg(r.ok ? { ok: true, text: "Configurações salvas." } : { ok: false, text: r.error });
      if (r.ok) router.refresh();
    });
  }

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="s-margin">Margem de segurança mínima (R$)</Label>
        <Input id="s-margin" inputMode="decimal" value={margin} onChange={(e) => setMargin(e.target.value)} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="s-months">Meses da reserva de emergência</Label>
        <Input id="s-months" type="number" min={1} max={24} value={months} onChange={(e) => setMonths(e.target.value)} />
        <p className="text-xs text-muted-foreground">A meta da reserva é recalculada automaticamente (meses × custo essencial).</p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="s-pct">Comprometimento máximo com parcelas (%)</Label>
        <Input id="s-pct" type="number" min={1} max={100} value={pct} onChange={(e) => setPct(e.target.value)} />
      </div>
      <p className="text-xs text-muted-foreground">Dízimo fixo em 10% sobre as receitas marcadas (RN01).</p>
      {msg && <p className={msg.ok ? "text-sm text-primary" : "text-sm text-destructive"} role="status">{msg.text}</p>}
      <Button type="button" onClick={save} disabled={pending}>{pending ? "Salvando..." : "Salvar"}</Button>
    </div>
  );
}
