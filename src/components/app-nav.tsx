"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  CreditCard,
  HandCoins,
  Home,
  Receipt,
  Settings,
  Target,
} from "lucide-react";
import { cn } from "@/lib/utils";

const items = [
  { href: "/", label: "Início", icon: Home, mobile: true },
  { href: "/transacoes", label: "Extrato", icon: Receipt, mobile: true },
  { href: "/cartoes", label: "Cartões", icon: CreditCard, mobile: true },
  { href: "/metas", label: "Metas", icon: Target, mobile: true },
  { href: "/dividas", label: "Dívidas", icon: HandCoins, mobile: true },
  { href: "/analises", label: "Análises", icon: BarChart3, mobile: false },
  { href: "/configuracoes", label: "Ajustes", icon: Settings, mobile: false },
];

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname.startsWith(href);
}

/** Menu lateral (desktop). */
export function SideNav() {
  const pathname = usePathname();
  return (
    <nav className="flex flex-col gap-1">
      {items.map(({ href, label, icon: Icon }) => (
        <Link
          key={href}
          href={href}
          className={cn(
            "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors hover:bg-accent",
            isActive(pathname, href) && "bg-accent text-primary",
          )}
        >
          <Icon className="h-4 w-4" />
          {label}
        </Link>
      ))}
    </nav>
  );
}

/** Barra inferior (mobile). */
export function BottomNav() {
  const pathname = usePathname();
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 flex border-t bg-card md:hidden">
      {items
        .filter((i) => i.mobile)
        .map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            className={cn(
              "flex flex-1 flex-col items-center gap-1 py-2 text-[11px] text-muted-foreground",
              isActive(pathname, href) && "text-primary",
            )}
          >
            <Icon className="h-5 w-5" />
            {label}
          </Link>
        ))}
    </nav>
  );
}

/** Atalhos do topo no mobile para as telas que não cabem na barra inferior. */
export function TopShortcuts() {
  return (
    <div className="flex items-center gap-1 md:hidden">
      <Link href="/analises" aria-label="Análises" className="rounded-md p-2 hover:bg-accent">
        <BarChart3 className="h-5 w-5" />
      </Link>
      <Link href="/configuracoes" aria-label="Ajustes" className="rounded-md p-2 hover:bg-accent">
        <Settings className="h-5 w-5" />
      </Link>
    </div>
  );
}
