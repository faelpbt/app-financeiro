"use client";

import { Bar, BarChart, CartesianGrid, Legend, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { tooltipStyle } from "@/components/charts/tooltip-style";
import { formatBRL } from "@/lib/money";

export interface IncomeMixDatum {
  label: string;
  salaryCents: number;
  extraCents: number;
}

const brl = (v: unknown) => formatBRL(Number(v));

/** Barras empilhadas por mês: salário vs. renda extra recebida. */
const axis = (v: number) => (v >= 100000 ? `${Math.round(v / 100000)}k` : `${v / 100}`);

export function IncomeMixChart({ data, metaCents }: { data: IncomeMixDatum[]; metaCents?: number }) {
  return (
    <div className="h-56 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: -12 }} maxBarSize={44}>
          <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
          <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={12} />
          <YAxis tickLine={false} axisLine={false} fontSize={11} tickFormatter={axis} width={44} />
          <Tooltip {...tooltipStyle} formatter={brl} cursor={{ fill: "transparent" }} />
          <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
          {metaCents ? <ReferenceLine y={metaCents} stroke="#0f1a19" strokeDasharray="2 3" ifOverflow="extendDomain" /> : null}
          <Bar dataKey="salaryCents" name="Salário" stackId="a" fill="#2f6fde" />
          <Bar dataKey="extraCents" name="Renda extra" stackId="a" fill="#e88a17" radius={[6, 6, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
