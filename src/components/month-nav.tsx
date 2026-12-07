import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { addMonths, competenceLabel } from "@/lib/competence";

/** Seletor de competência por links (?m=YYYY-MM). */
export function MonthNav({ competence, basePath }: { competence: string; basePath: string }) {
  const label = competenceLabel(competence);
  const href = (c: string) => `${basePath}?m=${c}`;
  return (
    <div className="flex items-center gap-1">
      <Link href={href(addMonths(competence, -1))} aria-label="Mês anterior" className="rounded-md p-2 hover:bg-accent">
        <ChevronLeft className="h-5 w-5" />
      </Link>
      <span className="min-w-40 text-center text-sm font-medium capitalize">{label}</span>
      <Link href={href(addMonths(competence, 1))} aria-label="Próximo mês" className="rounded-md p-2 hover:bg-accent">
        <ChevronRight className="h-5 w-5" />
      </Link>
    </div>
  );
}
