/** Regras de conta e LGPD (RF14): confirmação de exclusão e nome do arquivo de exportação. */
export const DELETE_CONFIRM_WORD = "EXCLUIR";

export function isDeleteConfirmed(text: string): boolean {
  return text.trim().toUpperCase() === DELETE_CONFIRM_WORD;
}

/** Ex.: financas-pessoais-2026-12-09.json */
export function exportFileName(isoDate: string): string {
  return `financas-pessoais-${isoDate}.json`;
}
