"use client";

import { Bar, BarChart, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatBRL } from "@/lib/money";

export interface IncomeMixDatum {
  label: string;
  salaryCents: number;
  extraCents: number;
}

const brl = (v: unknown) => formatBRL(Number(v));

/** Barras empilhadas por mês: salário vs. renda extra recebida. */
export function IncomeMixChart({ data }: { data: IncomeMixDatum[] }) {
  return (
    <div className="h-56 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} maxBarSize={72}>
          <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={12} />
          <YAxis hide />
          <Tooltip formatter={brl} cursor={{ fill: "transparent" }} />
          <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
          <Bar dataKey="salaryCents" name="Salário" stackId="a" fill="#0ea5e9" />
          <Bar dataKey="extraCents" name="Renda extra" stackId="a" fill="#10b981" radius={[6, 6, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
