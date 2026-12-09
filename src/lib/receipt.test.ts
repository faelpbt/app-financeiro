import { describe, expect, it } from "vitest";
import { createRateLimiter, parseReceiptJson, validateReceiptFile } from "./receipt";

describe("parseReceiptJson", () => {
  it("lê os campos principais e converte para centavos", () => {
    const r = parseReceiptJson(JSON.stringify({ amount: 88.16, date: "2026-12-08", merchant: " Mercado Bom ", method: "pix" }));
    expect(r).toEqual({ amountCents: 8816, date: "2026-12-08", merchant: "Mercado Bom", method: "PIX" });
  });
  it("descarta campo duvidoso em vez de inventar", () => {
    const r = parseReceiptJson(JSON.stringify({ amount: -5, date: "08/12/2026", merchant: "Loja", method: "boleto" }));
    expect(r).toEqual({ amountCents: null, date: null, merchant: "Loja", method: null });
  });
  it("rejeita data inexistente", () => {
    expect(parseReceiptJson(JSON.stringify({ amount: 10, date: "2026-02-31" }))?.date).toBeNull();
  });
  it("devolve null quando nada foi identificado ou o JSON é inválido", () => {
    expect(parseReceiptJson(JSON.stringify({ amount: null, date: null, merchant: null, method: null }))).toBeNull();
    expect(parseReceiptJson("não é json")).toBeNull();
  });
});

describe("validateReceiptFile", () => {
  it("aceita imagens e PDF até 10 MB", () => {
    expect(validateReceiptFile({ size: 1000, type: "image/png" })).toBeNull();
    expect(validateReceiptFile({ size: 10 * 1024 * 1024, type: "application/pdf" })).toBeNull();
  });
  it("recusa formato e tamanho inválidos", () => {
    expect(validateReceiptFile({ size: 1000, type: "image/gif" })).toMatch(/Formato/);
    expect(validateReceiptFile({ size: 10 * 1024 * 1024 + 1, type: "image/png" })).toMatch(/10 MB/);
  });
});

describe("createRateLimiter", () => {
  it("bloqueia acima do limite e libera quando a janela passa", () => {
    let t = 0;
    const allow = createRateLimiter(2, 60_000, () => t);
    expect(allow("u")).toBe(true);
    expect(allow("u")).toBe(true);
    expect(allow("u")).toBe(false);
    expect(allow("outro")).toBe(true);
    t = 61_000;
    expect(allow("u")).toBe(true);
  });
});
