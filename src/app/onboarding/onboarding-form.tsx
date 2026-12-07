"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  calculateEmergencyReserve,
  calculateEssentialCost,
  computeAllocation,
} from "@/lib/engines/budget-engine";
import { formatBRL, parseBRLToCents } from "@/lib/money";
import { completeOnboardingAction } from "@/server/onboarding";

const STEPS = ["Salário", "Cartão", "Reserva"] as const;

export function OnboardingForm() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const [salary, setSalary] = useState("");
  const [salaryDay, setSalaryDay] = useState("5");
  const [incideDizimo, setIncideDizimo] = useState(true);

  const [withCard, setWithCard] = useState(false);
  const [cardName, setCardName] = useState("");
  const [cardLimit, setCardLimit] = useState("");
  const [closingDay, setClosingDay] = useState("");
  const [dueDay, setDueDay] = useState("");

  const [saved, setSaved] = useState("");

  const salaryCents = parseBRLToCents(salary) ?? 0;
  const savedCents = parseBRLToCents(saved) ?? 0;

  // RN19 ao vivo: o usuário só informa o saldo já guardado.
  const reserve = useMemo(() => {
    const base = computeAllocation([
      { amountCents: salaryCents, incideDizimo, incideAlocacao: true },
    ]).baseCents;
    const essential = calculateEssentialCost({ previousNeedsCents: [], activeNeedsRules: [], allocableBaseCents: base });
    const r = calculateEmergencyReserve({
      essentialCostCents: essential.cents,
      minEmergencyMonths: 3,
      currentCents: savedCents,
      allocableBaseCents: base,
    });
    return { base, essentialCents: essential.cents, ...r };
  }, [salaryCents, incideDizimo, savedCents]);

  function next() {
    setError(null);
    if (step === 0) {
      const day = Number(salaryDay);
      if (salaryCents <= 0) return setError("Informe o valor do salário.");
      if (!Number.isInteger(day) || day < 1 || day > 31) return setError("Dia de recebimento inválido.");
    }
    if (step === 1 && withCard) {
      const limit = parseBRLToCents(cardLimit);
      const c = Number(closingDay);
      const d = Number(dueDay);
      if (!cardName.trim()) return setError("Dê um nome ao cartão.");
      if (!limit || limit <= 0) return setError("Informe o limite do cartão.");
      if (!(c >= 1 && c <= 31 && d >= 1 && d <= 31)) return setError("Dias de fechamento e vencimento inválidos.");
    }
    setStep(step + 1);
  }

  function finish() {
    setError(null);
    startTransition(async () => {
      const result = await completeOnboardingAction({
        salaryCents,
        salaryDay: Number(salaryDay),
        salaryIncideDizimo: incideDizimo,
        reserveSavedCents: savedCents,
        card: withCard
          ? {
              name: cardName,
              limitCents: parseBRLToCents(cardLimit) ?? 0,
              closingDay: Number(closingDay),
              dueDay: Number(dueDay),
            }
          : null,
      });
      if (!result.ok) return setError(result.error);
      router.replace("/");
      router.refresh();
    });
  }

  return (
    <Card className="w-full">
      <CardHeader>
        <CardDescription>
          Passo {step + 1} de {STEPS.length}
        </CardDescription>
        <CardTitle>{STEPS[step]}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {step === 0 && (
          <>
            <div className="space-y-1.5">
              <Label htmlFor="salary">Salário líquido mensal</Label>
              <Input id="salary" inputMode="decimal" placeholder="7.200,00" value={salary} onChange={(e) => setSalary(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="day">Dia em que você recebe</Label>
              <Input id="day" inputMode="numeric" value={salaryDay} onChange={(e) => setSalaryDay(e.target.value)} />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={incideDizimo} onChange={(e) => setIncideDizimo(e.target.checked)} />
              Calcular dízimo (10%) automaticamente sobre o salário
            </label>
          </>
        )}

        {step === 1 && (
          <>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={withCard} onChange={(e) => setWithCard(e.target.checked)} />
              Quero cadastrar meu cartão de crédito agora
            </label>
            {withCard ? (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="cardName">Nome do cartão</Label>
                  <Input id="cardName" value={cardName} onChange={(e) => setCardName(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cardLimit">Limite total</Label>
                  <Input id="cardLimit" inputMode="decimal" value={cardLimit} onChange={(e) => setCardLimit(e.target.value)} />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="closing">Dia de fechamento</Label>
                    <Input id="closing" inputMode="numeric" value={closingDay} onChange={(e) => setClosingDay(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="due">Dia de vencimento</Label>
                    <Input id="due" inputMode="numeric" value={dueDay} onChange={(e) => setDueDay(e.target.value)} />
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Você pode cadastrar o cartão depois, na tela de Cartões.</p>
            )}
          </>
        )}

        {step === 2 && (
          <>
            <p className="text-sm text-muted-foreground">
              Calculamos a sua reserva de emergência (3 meses de custos essenciais). Você só precisa dizer quanto já
              tem guardado.
            </p>
            <div className="space-y-1.5">
              <Label htmlFor="saved">Quanto você já tem guardado?</Label>
              <Input id="saved" inputMode="decimal" placeholder="0,00" value={saved} onChange={(e) => setSaved(e.target.value)} />
            </div>
            <dl className="space-y-2 rounded-md bg-muted p-3 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Renda alocável (após o dízimo)</dt>
                <dd className="font-medium">{formatBRL(reserve.base)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Custo essencial estimado</dt>
                <dd className="font-medium">{formatBRL(reserve.essentialCents)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Meta da reserva (3 meses)</dt>
                <dd className="font-medium">{formatBRL(reserve.targetCents)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Aporte mensal sugerido</dt>
                <dd className="font-semibold text-primary">{formatBRL(reserve.suggestedMonthlyCents)}</dd>
              </div>
            </dl>
            <p className="text-xs text-muted-foreground">
              O custo essencial é uma estimativa (50% da renda alocável) e passa a usar a média dos seus gastos reais
              conforme o histórico cresce.
            </p>
          </>
        )}

        {error && <p className="text-sm text-destructive">{error}</p>}

        <div className="flex justify-between gap-2 pt-2">
          <Button type="button" variant="ghost" disabled={step === 0 || pending} onClick={() => setStep(step - 1)}>
            Voltar
          </Button>
          {step < STEPS.length - 1 ? (
            <Button type="button" onClick={next}>
              Continuar
            </Button>
          ) : (
            <Button type="button" onClick={finish} disabled={pending}>
              {pending ? "Salvando..." : "Concluir"}
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
