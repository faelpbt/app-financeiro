"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  CreditCard,
  HandCoins,
  Home,
  ListChecks,
  Settings,
  Target,
} from "lucide-react";
import { cn } from "@/lib/utils";

const items = [
  { href: "/", label: "Início", icon: Home, mobile: true },
  { href: "/transacoes", label: "Transações", icon: ListChecks, mobile: true },
  { href: "/cartoes", label: "Cartões", icon: CreditCard, mobile: true },
  { href: "/metas", label: "Metas", icon: Target, mobile: true },
  { href: "/dividas", label: "Dívidas", icon: HandCoins, mobile: false },
  { href: "/analises", label: "Análises", icon: BarChart3, mobile: true },
  { href: "/configuracoes", label: "Configurações", icon: Settings, mobile: false },
];

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname.startsWith(href);
}

/** Menu lateral (desktop): pílula petróleo no item ativo. */
export function SideNav() {
  const pathname = usePathname();
  return (
    <nav className="flex flex-col gap-1">
      {items.map(({ href, label, icon: Icon }) => (
        <Link
          key={href}
          href={href}
          className={cn(
            "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold text-muted-foreground transition-colors hover:bg-accent",
            isActive(pathname, href) && "bg-brand text-white hover:bg-brand",
          )}
        >
          <Icon className="h-[18px] w-[18px]" />
          {label}
        </Link>
      ))}
    </nav>
  );
}

/** Barra inferior (celular): as cinco telas principais. */
export function BottomNav() {
  const pathname = usePathname();
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 flex border-t bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
      {items
        .filter((i) => i.mobile)
        .map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            className={cn(
              "flex min-h-[56px] flex-1 flex-col items-center justify-center gap-0.5 text-xs font-semibold text-muted-foreground",
              isActive(pathname, href) && "text-brand",
            )}
          >
            <Icon className="h-5 w-5" />
            {label}
          </Link>
        ))}
    </nav>
  );
}

/** Atalhos da faixa no celular para as telas que não cabem na barra inferior. */
export function TopShortcuts() {
  return (
    <div className="flex items-center gap-1 md:hidden">
      <Link href="/dividas" aria-label="Dívidas" className="rounded-xl p-2 text-white/80 hover:bg-white/10">
        <HandCoins className="h-5 w-5" />
      </Link>
      <Link href="/configuracoes" aria-label="Configurações" className="rounded-xl p-2 text-white/80 hover:bg-white/10">
        <Settings className="h-5 w-5" />
      </Link>
    </div>
  );
}
