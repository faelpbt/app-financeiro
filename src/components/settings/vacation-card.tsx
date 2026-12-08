"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Gift, Plane } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Modal } from "@/components/ui/modal";
import { addMonths, currentCompetence } from "@/lib/competence";
import { thirteenthParts, vacationExtraCents, type ThirteenthMode } from "@/lib/engines/vacation-engine";
import { formatBRL, parseBRLToCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import { createThirteenthAction, createVacationAction } from "@/server/vacation";

const chip = (active: boolean) =>
  cn("rounded-full border px-3 py-1.5 text-sm transition-colors", active ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-accent");

export function VacationCard({ salaryCents }: { salaryCents: number | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState<"vacation" | "thirteenth" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  // Férias
  const [vComp, setVComp] = useState(currentCompetence());
  const [vReceived, setVReceived] = useState("");
  const [vNext, setVNext] = useState("");
  const [vTithe, setVTithe] = useState(true);

  // 13º
  const year = Number(currentCompetence().slice(0, 4));
  const [tMode, setTMode] = useState<ThirteenthMode>("TWO");
  const [tTotal, setTTotal] = useState("");
  const [tFirst, setTFirst] = useState("");
  const [tDate1, setTDate1] = useState(`${year}-11-30`);
  const [tDate2, setTDate2] = useState(`${year}-12-20`);
  const [tTithe, setTTithe] = useState(true);

  const received = parseBRLToCents(vReceived) ?? 0;
  const extraPreview = salaryCents ? vacationExtraCents(received, salaryCents) : 0;
  const total = parseBRLToCents(tTotal) ?? 0;
  const firstInput = parseBRLToCents(tFirst);
  const parts = total > 0 ? thirteenthParts(total, tMode, tMode === "TWO" ? (firstInput ?? undefined) : undefined) : [];

  function close() {
    setOpen(null);
    setError(null);
  }

  function saveVacation() {
    setError(null);
    start(async () => {
      const res = await createVacationAction({
        competence: vComp,
        receivedCents: received,
        nextSalaryCents: parseBRLToCents(vNext),
        incideDizimo: vTithe,
      });
      if (!res.ok) return setError(res.error);
      setDone("Férias lançadas. A diferença está em Extrato como renda extra pendente.");
      close();
      router.refresh();
    });
  }

  function saveThirteenth() {
    setError(null);
    start(async () => {
      const res = await createThirteenthAction({
        year: Number(tDate1.slice(0, 4)),
        mode: tMode,
        totalCents: total,
        firstCents: tMode === "TWO" ? firstInput : null,
        firstDate: tDate1,
        secondDate: tMode === "TWO" ? tDate2 : null,
        incideDizimo: tTithe,
      });
      if (!res.ok) return setError(res.error);
      setDone("13º lançado como renda extra pendente. Marque como recebido no Extrato quando cair.");
      close();
      router.refresh();
    });
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        O orçamento 50/30/20 continua usando o salário normal. O que vier a mais nas férias e o 13º entram como renda
        extra (com dízimo) e viram caixa extra, sem mexer nos tetos.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={() => { setDone(null); setOpen("vacation"); }}>
          <Plane className="mr-2 h-4 w-4" /> Lançar férias
        </Button>
        <Button type="button" variant="outline" onClick={() => { setDone(null); setOpen("thirteenth"); }}>
          <Gift className="mr-2 h-4 w-4" /> Lançar 13º salário
        </Button>
      </div>
      {done && <p className="text-sm text-primary">{done}</p>}

      <Modal
        open={open === "vacation"}
        onClose={close}
        title="Lançar férias"
        description="Informe o mês das férias e quanto vai receber nele."
        footer={
          <>
            <Button type="button" variant="outline" onClick={close} disabled={pending}>Cancelar</Button>
            <Button type="button" onClick={saveVacation} disabled={pending}>{pending ? "Salvando..." : "Lançar"}</Button>
          </>
        }
      >
        <div className="space-y-1.5">
          <Label>Mês das férias</Label>
          <Input type="month" value={vComp} onChange={(e) => setVComp(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label>Valor total que vai receber nesse mês</Label>
          <Input inputMode="decimal" placeholder="0,00" value={vReceived} onChange={(e) => setVReceived(e.target.value)} />
          {salaryCents ? (
            <p className="text-xs text-muted-foreground">
              Salário do mês: {formatBRL(salaryCents)}.{" "}
              {extraPreview > 0 ? `Diferença lançada como renda extra: ${formatBRL(extraPreview)}.` : "Precisa ser maior que o salário."}
            </p>
          ) : null}
        </div>
        <div className="space-y-1.5">
          <Label>Salário líquido de {vComp ? addMonths(vComp, 1).split("-").reverse().join("/") : "mês seguinte"} (opcional)</Label>
          <Input inputMode="decimal" placeholder="Deixe vazio se não mudar" value={vNext} onChange={(e) => setVNext(e.target.value)} />
          <p className="text-xs text-muted-foreground">Se o adiantamento reduz o salário do mês seguinte, informe o valor que vai cair.</p>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={vTithe} onChange={(e) => setVTithe(e.target.checked)} />
          Dízimo incide sobre a diferença
        </label>
        {error && <p className="text-sm text-destructive">{error}</p>}
      </Modal>

      <Modal
        open={open === "thirteenth"}
        onClose={close}
        title="Lançar 13º salário"
        footer={
          <>
            <Button type="button" variant="outline" onClick={close} disabled={pending}>Cancelar</Button>
            <Button type="button" onClick={saveThirteenth} disabled={pending}>{pending ? "Salvando..." : "Lançar"}</Button>
          </>
        }
      >
        <div className="flex gap-2">
          <button type="button" className={chip(tMode === "TWO")} onClick={() => setTMode("TWO")}>Em 2 parcelas</button>
          <button type="button" className={chip(tMode === "SINGLE")} onClick={() => setTMode("SINGLE")}>De uma vez</button>
        </div>
        <div className="space-y-1.5">
          <Label>Valor total do 13º</Label>
          <Input inputMode="decimal" placeholder="0,00" value={tTotal} onChange={(e) => setTTotal(e.target.value)} />
        </div>
        {tMode === "TWO" && (
          <div className="space-y-1.5">
            <Label>Valor da 1ª parcela (opcional)</Label>
            <Input inputMode="decimal" placeholder="Vazio = metade" value={tFirst} onChange={(e) => setTFirst(e.target.value)} />
          </div>
        )}
        <div className={cn("grid gap-3", tMode === "TWO" ? "grid-cols-2" : "grid-cols-1")}>
          <div className="space-y-1.5">
            <Label>{tMode === "TWO" ? "Data da 1ª parcela" : "Data do pagamento"}</Label>
            <Input
              type="date"
              value={tDate1}
              onChange={(e) => {
                const v = e.target.value;
                setTDate1(v);
                // Mudou o ano da 1ª parcela: a 2ª acompanha o mesmo ano (mantém dia e mês).
                if (/^\d{4}-/.test(v) && /^\d{4}-/.test(tDate2) && v.slice(0, 4) !== tDate2.slice(0, 4)) {
                  setTDate2(v.slice(0, 4) + tDate2.slice(4));
                }
              }}
            />
          </div>
          {tMode === "TWO" && (
            <div className="space-y-1.5">
              <Label>Data da 2ª parcela</Label>
              <Input type="date" value={tDate2} onChange={(e) => setTDate2(e.target.value)} />
            </div>
          )}
        </div>
        {parts.length > 0 && (
          <p className="text-xs text-muted-foreground">
            {parts.map((p, i) => `${parts.length > 1 ? `${i + 1}ª: ` : ""}${formatBRL(p)}`).join(" · ")}
          </p>
        )}
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={tTithe} onChange={(e) => setTTithe(e.target.checked)} />
          Dízimo incide sobre o 13º
        </label>
        {error && <p className="text-sm text-destructive">{error}</p>}
      </Modal>
    </div>
  );
}
