import { describe, expect, it } from "vitest";
import { exportFileName, isDeleteConfirmed } from "./account";

describe("conta e LGPD", () => {
  it("só confirma a exclusão com a palavra certa, sem diferenciar maiúsculas", () => {
    expect(isDeleteConfirmed("EXCLUIR")).toBe(true);
    expect(isDeleteConfirmed("  excluir ")).toBe(true);
    expect(isDeleteConfirmed("excluir tudo")).toBe(false);
    expect(isDeleteConfirmed("")).toBe(false);
  });
  it("monta o nome do arquivo de exportação com a data", () => {
    expect(exportFileName("2026-12-09")).toBe("financas-pessoais-2026-12-09.json");
  });
});
