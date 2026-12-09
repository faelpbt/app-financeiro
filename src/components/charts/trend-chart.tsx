"use client";

import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { tooltipStyle } from "@/components/charts/tooltip-style";
import { formatBRL } from "@/lib/money";

export interface TrendDatum {
  label: string;
  incomeCents: number;
  outflowCents: number;
}

const brl = (v: unknown) => formatBRL(Number(v));
const axis = (v: number) => (v >= 100000 ? `${Math.round(v / 100000)}k` : `${v / 100}`);

/** Receitas × saídas (+ dízimo) em barras lado a lado: por dia (visão mensal) ou por mês (demais períodos). */
export function TrendChart({ data, labelPrefix = "" }: { data: TrendDatum[]; labelPrefix?: string }) {
  return (
    <div className="h-56 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: -12 }} barGap={2}>
          <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
          <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={12} interval="preserveStartEnd" minTickGap={8} />
          <YAxis tickLine={false} axisLine={false} fontSize={11} tickFormatter={axis} width={44} />
          <Tooltip {...tooltipStyle} formatter={brl} labelFormatter={(l) => `${labelPrefix}${l}`} cursor={{ fill: "transparent" }} />
          <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
          <Bar dataKey="incomeCents" name="Receitas" fill="#0f9f7e" radius={[4, 4, 0, 0]} maxBarSize={18} />
          <Bar dataKey="outflowCents" name="Saídas + dízimo" fill="#e0483b" radius={[4, 4, 0, 0]} maxBarSize={18} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
