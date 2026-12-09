import Link from "next/link";
import { ArrowDown, ArrowUp } from "lucide-react";
import type { RankItem } from "@/lib/engines/spending-engine";
import { formatBRL } from "@/lib/money";
import { cn } from "@/lib/utils";

export const fmtPct = (n: number) => `${n.toFixed(1).replace(".", ",")}%`;

function Variation({ pct }: { pct: number | null }) {
  if (pct === null) return <span className="text-xs text-muted-foreground">sem base anterior</span>;
  if (pct === 0) return <span className="text-xs text-muted-foreground">igual ao anterior</span>;
  const up = pct > 0;
  const Icon = up ? ArrowUp : ArrowDown;
  return (
    <span className={cn("inline-flex items-center gap-0.5 text-xs font-medium", up ? "text-destructive" : "text-primary")}>
      <Icon className="h-3 w-3" />
      {fmtPct(Math.abs(pct))}
    </span>
  );
}

/** Barras horizontais do ranking de gastos. Com `hrefFor`, cada linha abre o detalhe do item. */
export function RankBars({
  items,
  hrefFor,
  compact = false,
  activeKey,
}: {
  items: RankItem[];
  hrefFor?: (item: RankItem) => string;
  compact?: boolean;
  activeKey?: string | null;
}) {
  const max = Math.max(1, ...items.map((i) => i.totalCents));
  return (
    <ul className="space-y-3">
      {items.map((item, idx) => {
        const body = (
          <div className={cn("space-y-1.5 rounded-lg p-2", hrefFor && "hover:bg-accent", activeKey === item.key && "bg-accent")}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 truncate text-sm font-medium">
                <span className="mr-2 text-muted-foreground">{idx + 1}.</span>
                {item.label}
              </span>
              <span className="shrink-0 text-sm font-semibold">{formatBRL(item.totalCents)}</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-muted">
              <div className="bar-grow h-full rounded-full bg-primary" style={{ width: `${(item.totalCents / max) * 100}%` }} />
            </div>
            {!compact && (
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-0.5 text-xs text-muted-foreground">
                <span>
                  {item.count} {item.count === 1 ? "lançamento" : "lançamentos"} · ticket médio {formatBRL(item.avgCents)} ·{" "}
                  {fmtPct(item.sharePct)} das despesas
                </span>
                <Variation pct={item.variationPct} />
              </div>
            )}
          </div>
        );
        return <li key={item.key}>{hrefFor ? <Link href={hrefFor(item)}>{body}</Link> : body}</li>;
      })}
    </ul>
  );
}
