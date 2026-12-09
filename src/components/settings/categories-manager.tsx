"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { ActionMenu } from "@/components/ui/action-menu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmDialog, Modal } from "@/components/ui/modal";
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
  const [formFor, setFormFor] = useState<string | "new" | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<CategoryRow | null>(null);
  const [name, setName] = useState("");
  const [group, setGroup] = useState<"NEEDS" | "LIFESTYLE" | "GOALS">("NEEDS");
  const [limit, setLimit] = useState("");
  const [strict, setStrict] = useState(false);

  function openForm(c?: CategoryRow) {
    setFormError(null);
    setFormFor(c?.id ?? "new");
    setName(c?.name ?? "");
    setGroup(c && c.defaultBudgetGroup !== "TITHE" ? c.defaultBudgetGroup : "NEEDS");
    setLimit(c?.monthlyLimitCents ? (c.monthlyLimitCents / 100).toFixed(2).replace(".", ",") : "");
    setStrict(c?.strictLimit ?? false);
  }

  function save() {
    setFormError(null);
    const cents = limit.trim() ? parseBRLToCents(limit) : null;
    if (limit.trim() && (cents === null || cents <= 0)) return setFormError("Teto inválido.");
    const payload = { name, group, monthlyLimitCents: cents, strictLimit: strict };
    start(async () => {
      const r = formFor === "new" ? await createCategoryAction(payload) : await updateCategoryAction(formFor!, payload);
      if (!r.ok) return setFormError(r.error);
      setFormFor(null);
      router.refresh();
    });
  }

  function remove() {
    if (!deleting) return;
    setError(null);
    start(async () => {
      const r = await deleteCategoryAction(deleting.id);
      if (!r.ok) return setError(r.error);
      setDeleting(null);
      router.refresh();
    });
  }

  return (
    <div className="space-y-3">
      <Button type="button" variant="outline" onClick={() => openForm()}>
        <Plus className="h-4 w-4" /> Nova categoria
      </Button>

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
              <ActionMenu
                label={`Ações de ${c.name}`}
                items={[
                  { label: "Editar", icon: <Pencil className="h-4 w-4" />, onClick: () => openForm(c) },
                  { label: "Excluir", icon: <Trash2 className="h-4 w-4" />, destructive: true, onClick: () => { setError(null); setDeleting(c); } },
                ]}
              />
            )}
          </li>
        ))}
      </ul>

      <Modal
        open={formFor !== null}
        onClose={() => setFormFor(null)}
        title={formFor === "new" ? "Nova categoria" : "Editar categoria"}
        footer={
          <>
            <Button type="button" variant="outline" onClick={() => setFormFor(null)} disabled={pending}>Cancelar</Button>
            <Button type="button" onClick={save} disabled={pending}>{pending ? "Salvando..." : "Salvar"}</Button>
          </>
        }
      >
        <div className="space-y-1.5">
          <Label htmlFor="c-name">Nome</Label>
          <Input id="c-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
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
        {formError && <p className="text-sm text-destructive">{formError}</p>}
      </Modal>

      <ConfirmDialog
        open={deleting !== null}
        title="Excluir categoria?"
        description={`"${deleting?.name ?? ""}" será removida. Os lançamentos ficam sem categoria.`}
        confirmLabel="Excluir"
        destructive
        busy={pending}
        error={error}
        onCancel={() => { setDeleting(null); setError(null); }}
        onConfirm={remove}
      />
    </div>
  );
}
