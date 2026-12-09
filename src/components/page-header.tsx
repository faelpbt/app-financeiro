import { signOut } from "@/app/actions/auth";
import { TopShortcuts } from "@/components/app-nav";
import { LogOut } from "lucide-react";

/** Faixa petróleo no topo de cada tela (protótipo). No celular leva os atalhos que não cabem na barra inferior. */
export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: React.ReactNode }) {
  return (
    <header className="bg-brand px-4 pb-5 pt-5 text-white md:px-8 md:py-6">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-extrabold tracking-tight md:text-3xl">{title}</h1>
          {subtitle && <p className="mt-0.5 text-sm text-white/70">{subtitle}</p>}
        </div>
        <div className="flex items-center gap-1">
          {children}
          <TopShortcuts />
          <form action={signOut} className="md:hidden">
            <button type="submit" aria-label="Sair" className="rounded-xl p-2 text-white/80 hover:bg-white/10">
              <LogOut className="h-5 w-5" />
            </button>
          </form>
        </div>
      </div>
    </header>
  );
}
