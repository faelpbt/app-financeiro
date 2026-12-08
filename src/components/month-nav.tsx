"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { addMonths, competenceLabel, currentCompetence } from "@/lib/competence";
import { cn } from "@/lib/utils";

const MONTHS = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];

/** Seletor de competência (?m=YYYY-MM): setas para mês a mês e um painel para pular direto de ano e mês. */
export function MonthNav({ competence, basePath }: { competence: string; basePath: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(Number(competence.slice(0, 4)));
  const boxRef = useRef<HTMLDivElement>(null);

  const raw = competenceLabel(competence);
  const label = raw.charAt(0).toUpperCase() + raw.slice(1);
  const selectedYear = Number(competence.slice(0, 4));
  const selectedMonth = Number(competence.slice(5, 7));
  const today = currentCompetence();
  const href = (c: string) => `${basePath}${basePath.includes("?") ? "&" : "?"}m=${c}`;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function pick(month: number) {
    setOpen(false);
    router.push(href(`${year}-${String(month).padStart(2, "0")}`));
  }

  return (
    <div className="relative flex items-center gap-1" ref={boxRef}>
      <Link href={href(addMonths(competence, -1))} aria-label="Mês anterior" className="rounded-md p-2 hover:bg-accent">
        <ChevronLeft className="h-5 w-5" />
      </Link>
      <button
        type="button"
        onClick={() => {
          setYear(selectedYear);
          setOpen((o) => !o);
        }}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="flex min-w-40 items-center justify-center gap-1.5 rounded-md border border-transparent px-2 py-1.5 text-sm font-medium hover:border-border hover:bg-accent"
      >
        {label}
        <ChevronDown className={cn("h-4 w-4 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      <Link href={href(addMonths(competence, 1))} aria-label="Próximo mês" className="rounded-md p-2 hover:bg-accent">
        <ChevronRight className="h-5 w-5" />
      </Link>

      {open && (
        <div
          role="dialog"
          aria-label="Escolher mês e ano"
          className="absolute right-0 top-full z-50 mt-2 w-64 rounded-xl border bg-card p-3 shadow-lg"
        >
          <div className="mb-2 flex items-center justify-between">
            <button type="button" aria-label="Ano anterior" onClick={() => setYear((y) => y - 1)} className="rounded-md p-1.5 hover:bg-accent">
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="text-sm font-semibold">{year}</span>
            <button type="button" aria-label="Próximo ano" onClick={() => setYear((y) => y + 1)} className="rounded-md p-1.5 hover:bg-accent">
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {MONTHS.map((name, i) => {
              const m = i + 1;
              const isSelected = year === selectedYear && m === selectedMonth;
              const isToday = `${year}-${String(m).padStart(2, "0")}` === today;
              return (
                <button
                  key={name}
                  type="button"
                  onClick={() => pick(m)}
                  className={cn(
                    "rounded-md border px-2 py-2 text-sm transition-colors",
                    isSelected ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-accent",
                    !isSelected && isToday && "border-primary text-primary",
                  )}
                >
                  {name}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              router.push(href(today));
            }}
            className="mt-2 w-full rounded-md py-1.5 text-center text-xs text-muted-foreground hover:bg-accent"
          >
            Ir para o mês atual
          </button>
        </div>
      )}
    </div>
  );
}
