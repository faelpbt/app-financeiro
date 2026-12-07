"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatBRL, parseBRLToCents } from "@/lib/money";
import { createCategoryAction, deleteCategoryAction, updateCategoryAction } from "@/server/settings";

export interface CategoryRow {
  id: string;
  name: string;
  defaultBudgetGroup: "TITHE" | "NEEDS" | "LIFESTYLE" | "GOALS";
  monthlyLimitCents: number | null;
  strictLimit: boolean;
}

const GROUPS = [
  { value: "NEEDS", label: "Necessidades" },
  { value: "LIFESTYLE", label: "Estilo de vida" },
  { value: "GOALS", label: "Metas" },
] as const;
const GROUP_LABEL: Record<string, string> = { NEEDS: "Necessidades", LIFESTYLE: "Estilo de vida", GOALS: "Metas", TITHE: "Dízimo" };

export function CategoriesManager({ categories }: { categories: CategoryRow[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | "new" | null>(null);
  const [name, setName] = useState("");
  const [group, setGroup] = useState<"NEEDS" | "LIFESTYLE" | "GOALS">("NEEDS");
  const [limit, setLimit] = useState("");
  const [strict, setStrict] = useState(false);

  function openForm(c?: CategoryRow) {
    setError(null);
    setEditingId(c?.id ?? "new");
    setName(c?.name ?? "");
    setGroup(c && c.defaultBudgetGroup !== "TITHE" ? c.defaultBudgetGroup : "NEEDS");
    setLimit(c?.monthlyLimitCents ? (c.monthlyLimitCents / 100).toFixed(2).replace(".", ",") : "");
    setStrict(c?.strictLimit ?? false);
  }

  function save() {
    setError(null);
    const cents = limit.trim() ? parseBRLToCents(limit) : null;
    if (limit.trim() && (cents === null || cents <= 0)) return setError("Teto inválido.");
    const payload = { name, group, monthlyLimitCents: cents, strictLimit: strict };
    start(async () => {
      const r = editingId === "new" ? await createCategoryAction(payload) : await updateCategoryAction(editingId!, payload);
      if (!r.ok) return setError(r.error);
      setEditingId(null);
      router.refresh();
    });
  }

  function remove(c: CategoryRow) {
    if (!window.confirm(`Excluir a categoria "${c.name}"? Os lançamentos ficam sem categoria.`)) return;
    start(async () => {
      const r = await deleteCategoryAction(c.id);
      if (!r.ok) return setError(r.error);
      router.refresh();
    });
  }

  return (
    <div className="space-y-3">
      <ul className="divide-y">
        {categories.map((c) => (
          <li key={c.id} className="flex items-center gap-3 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{c.name}</p>
              <p className="text-xs text-muted-foreground">
                {GROUP_LABEL[c.defaultBudgetGroup]}
                {c.monthlyLimitCents ? ` · teto ${formatBRL(c.monthlyLimitCents)}${c.strictLimit ? " (rígido)" : ""}` : " · sem teto"}
              </p>
            </div>
            {c.defaultBudgetGroup !== "TITHE" && (
              <>
                <button type="button" aria-label={`Editar ${c.name}`} className="text-muted-foreground hover:text-primary" onClick={() => openForm(c)}>
                  <Pencil className="h-4 w-4" />
                </button>
                <button type="button" aria-label={`Excluir ${c.name}`} className="text-muted-foreground hover:text-destructive" onClick={() => remove(c)}>
                  <Trash2 className="h-4 w-4" />
                </button>
              </>
            )}
          </li>
        ))}
      </ul>

      {editingId ? (
        <div className="space-y-3 rounded-md border p-3">
          <div className="space-y-1.5">
            <Label htmlFor="c-name">Nome</Label>
            <Input id="c-name" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="c-group">Grupo do orçamento</Label>
            <select id="c-group" value={group} onChange={(e) => setGroup(e.target.value as typeof group)} className="block h-10 w-full rounded-md border border-input bg-background px-2 text-sm">
              {GROUPS.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="c-limit">Teto mensal (opcional)</Label>
            <Input id="c-limit" inputMode="decimal" placeholder="0,00" value={limit} onChange={(e) => setLimit(e.target.value)} />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={strict} onChange={(e) => setStrict(e.target.checked)} />
            Teto rígido (bloqueia lançamentos acima do teto)
          </label>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <div className="flex gap-2">
            <Button type="button" onClick={save} disabled={pending}>{pending ? "Salvando..." : "Salvar"}</Button>
            <Button type="button" variant="outline" onClick={() => setEditingId(null)}>Cancelar</Button>
          </div>
        </div>
      ) : (
        <>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <Button type="button" variant="outline" onClick={() => openForm()}>Nova categoria</Button>
        </>
      )}
    </div>
  );
}
