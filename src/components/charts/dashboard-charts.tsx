"use client";

import {
  Bar,
  BarChart,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { tooltipStyle } from "@/components/charts/tooltip-style";
import { formatBRL } from "@/lib/money";

const brl = (v: unknown) => formatBRL(Number(v));

export interface FlowDatum {
  name: string;
  value: number;
  color: string;
}

/** Receitas vs. saídas vs. saldo livre (barras comparativas). */
export function FlowChart({ data }: { data: FlowDatum[] }) {
  return (
    <div className="h-56 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <XAxis dataKey="name" tickLine={false} axisLine={false} fontSize={12} />
          <YAxis hide />
          <Tooltip {...tooltipStyle} formatter={brl} cursor={{ fill: "transparent" }} />
          <Bar dataKey="value" radius={[6, 6, 0, 0]}>
            {data.map((d) => (
              <Cell key={d.name} fill={d.color} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export interface SplitDatum {
  name: string;
  value: number;
  color: string;
}

/** Distribuição real do gasto entre Necessidades, Estilo de Vida e Objetivos (rosca). */
export function SplitChart({ data }: { data: SplitDatum[] }) {
  const total = data.reduce((a, d) => a + d.value, 0);
  if (total === 0) {
    return <p className="py-10 text-center text-sm text-muted-foreground">Sem gastos lançados neste mês.</p>;
  }
  return (
    <div className="h-56 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie data={data} dataKey="value" nameKey="name" innerRadius={55} outerRadius={85} paddingAngle={2}>
            {data.map((d) => (
              <Cell key={d.name} fill={d.color} />
            ))}
          </Pie>
          <Tooltip {...tooltipStyle} formatter={brl} />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}
