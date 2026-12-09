"use client";

import { useState } from "react";
import { Calculator } from "lucide-react";
import { TopShortcuts } from "@/components/app-nav";
import { SimulatorModal } from "@/components/forecast/closing-forecast";
import type { Forecast } from "@/lib/engines/forecast-engine";
import { formatBRL } from "@/lib/money";

const SEGMENTS = [
  { key: "paid", color: "#ffffff", label: "Pago" },
  { key: "pending", color: "#e0483b", label: "A vencer" },
  { key: "variable", color: "#8da3a1", label: "Variáveis" },
  { key: "left", color: "#0f9f7e", label: "Sobra" },
] as const;

function Gauge({ forecast, endDay }: { forecast: Forecast; endDay: number }) {
  const f = forecast;
  const parts = {
    paid: Math.max(0, f.paidCents),
    pending: Math.max(0, f.pendingCents),
    variable: Math.max(0, f.variableRemainingCents),
    left: Math.max(0, f.projectedCents),
  };
  const total = parts.paid + parts.pending + parts.variable + parts.left || 1;
  let acc = 0;
  return (
    <div className="mx-auto w-full max-w-[300px]">
      <div className="relative">
        <svg viewBox="0 0 200 106" className="w-full" aria-hidden>
          <path d="M 14 100 A 86 86 0 0 1 186 100" fill="none" stroke="rgba(255,255,255,.12)" strokeWidth="16" pathLength={100} />
          {SEGMENTS.map((s) => {
            const len = (parts[s.key] / total) * 100;
            const el = len > 0 && (
              <path
                key={s.key}
                d="M 14 100 A 86 86 0 0 1 186 100"
                fill="none"
                stroke={s.color}
                strokeWidth="16"
                pathLength={100}
                strokeDasharray={`${Math.max(0, len - 0.6)} ${100 - Math.max(0, len - 0.6)}`}
                strokeDashoffset={-acc}
              />
            );
            acc += len;
            return el;
          })}
        </svg>
        <div className="absolute inset-x-0 bottom-0 text-center">
          <p className={`text-3xl font-extrabold leading-none tracking-tight ${f.projectedCents < 0 ? "text-[#ff9b90]" : ""}`}>{formatBRL(f.projectedCents).replace(/,\d\d$/, "")}</p>
          <p className="mt-1 text-xs text-white/70">sobra prevista no dia {endDay}</p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap justify-center gap-x-3 gap-y-1 text-xs text-white/80">
        {SEGMENTS.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-1.5">
            <span className="inline-block size-2 rounded-full" style={{ backgroundColor: s.color }} />
            {s.label}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Faixa petróleo do Início: saudação, medidor de sobra prevista e atalho "Posso gastar?" (RN14). */
export function HomeHero({
  name,
  forecast,
  daysInMonth,
  children,
}: {
  name: string;
  forecast: Forecast | null;
  daysInMonth: number;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <header className="bg-brand px-4 pb-6 pt-5 text-white md:px-8">
      <div className="mx-auto grid max-w-5xl items-center gap-5 md:grid-cols-[1fr_auto_1fr]">
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-2xl font-extrabold tracking-tight md:text-3xl">Olá, {name}</h1>
            <TopShortcuts />
          </div>
          {children}
        </div>
        {forecast ? <Gauge forecast={forecast} endDay={daysInMonth} /> : <div />}
        {forecast && (
          <div className="space-y-2 md:max-w-xs md:justify-self-end">
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl bg-white/10 p-3">
                <p className="text-xs text-white/70">Seguro hoje</p>
                <p className="text-lg font-extrabold">{formatBRL(forecast.safeToSpendCents).replace(/,\d\d$/, "")}</p>
              </div>
              <div className="rounded-xl bg-white/10 p-3">
                <p className="text-xs text-white/70">Por dia</p>
                <p className="text-lg font-extrabold">{forecast.daysRemaining > 0 ? formatBRL(forecast.dailySafeCents).replace(/,\d\d$/, "") : "—"}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-mint px-4 py-3 text-sm font-bold text-white hover:bg-mint/90"
            >
              <Calculator className="h-4 w-4" /> Posso gastar?
            </button>
            <SimulatorModal forecast={forecast} open={open} onClose={() => setOpen(false)} />
          </div>
        )}
      </div>
    </header>
  );
}
