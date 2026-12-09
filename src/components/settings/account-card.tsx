"use client";

import { useState, useTransition } from "react";
import { Download, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { DELETE_CONFIRM_WORD, isDeleteConfirmed } from "@/lib/account";
import { deleteAccountAction } from "@/server/account";

/** Seus dados (LGPD): exportação em JSON e exclusão definitiva da conta (RF14). */
export function AccountCard() {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function close() {
    setOpen(false);
    setText("");
    setError(null);
  }

  function confirmDelete() {
    setError(null);
    start(async () => {
      const res = await deleteAccountAction(text);
      if (res && !res.ok) setError(res.error);
    });
  }

  return (
    <>
      <Card>
        <CardHeader><CardTitle>Seus dados (LGPD)</CardTitle></CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-muted-foreground">Baixe uma cópia de tudo que o app guarda sobre você.</span>
            <Button asChild variant="outline" size="sm">
              <a href="/api/export" download><Download className="h-4 w-4" /> Exportar (JSON)</a>
            </Button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
            <span className="text-muted-foreground">Apaga a conta e todos os dados, sem volta.</span>
            <Button type="button" variant="outline" size="sm" className="text-destructive" onClick={() => setOpen(true)}>
              <Trash2 className="h-4 w-4" /> Excluir minha conta
            </Button>
          </div>
        </CardContent>
      </Card>

      <Modal
        open={open}
        onClose={close}
        title="Excluir conta definitivamente?"
        description="Lançamentos, cartões, metas, dívidas e configurações serão apagados e não podem ser recuperados. Exporte seus dados antes, se quiser guardar uma cópia."
        footer={
          <>
            <Button type="button" variant="outline" onClick={close} disabled={pending}>Cancelar</Button>
            <Button type="button" variant="destructive" onClick={confirmDelete} disabled={pending || !isDeleteConfirmed(text)}>
              {pending ? "Excluindo..." : "Excluir tudo"}
            </Button>
          </>
        }
      >
        <div className="space-y-2">
          <label htmlFor="del-confirm" className="text-sm">Digite <strong>{DELETE_CONFIRM_WORD}</strong> para confirmar:</label>
          <Input id="del-confirm" value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" />
          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
      </Modal>
    </>
  );
}
