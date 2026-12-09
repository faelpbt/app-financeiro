import { z } from "zod";

/** Limites e validação da leitura de comprovantes (RN13). Sem dependência de servidor: testável. */
export const MAX_RECEIPT_BYTES = 10 * 1024 * 1024;
export const RECEIPT_MIME_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
export const RECEIPT_ACCEPT = RECEIPT_MIME_TYPES.join(",");

export type ReceiptMethod = "PIX" | "DEBIT" | "CREDIT_CARD" | "CASH";

export interface ReceiptData {
  amountCents: number | null;
  /** AAAA-MM-DD */
  date: string | null;
  merchant: string | null;
  method: ReceiptMethod | null;
}

const rawSchema = z.object({
  amount: z.number().nullable().optional(),
  date: z.string().nullable().optional(),
  merchant: z.string().nullable().optional(),
  method: z.string().nullable().optional(),
});

function validIsoDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Converte a resposta JSON da IA em dados confiáveis; campo duvidoso vira null (o usuário confere). */
export function parseReceiptJson(text: string): ReceiptData | null {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return null;
  }
  const parsed = rawSchema.safeParse(json);
  if (!parsed.success) return null;
  const { amount, date, merchant, method } = parsed.data;

  const amountCents = typeof amount === "number" && Number.isFinite(amount) && amount > 0 && amount < 10_000_000 ? Math.round(amount * 100) : null;
  const iso = date && validIsoDate(date.trim()) ? date.trim() : null;
  const name = merchant?.trim() ? merchant.trim().slice(0, 80) : null;
  const m = method?.trim().toUpperCase();
  const methodOk: ReceiptMethod | null = m === "PIX" || m === "DEBIT" || m === "CREDIT_CARD" || m === "CASH" ? m : null;

  if (amountCents === null && iso === null && name === null && methodOk === null) return null;
  return { amountCents, date: iso, merchant: name, method: methodOk };
}

export function validateReceiptFile(file: { size: number; type: string }): string | null {
  if (!(RECEIPT_MIME_TYPES as readonly string[]).includes(file.type)) return "Formato não aceito. Use JPG, PNG, WEBP ou PDF.";
  if (file.size <= 0) return "O arquivo está vazio.";
  if (file.size > MAX_RECEIPT_BYTES) return "O arquivo passa de 10 MB.";
  return null;
}

/** Janela deslizante em memória: no máximo `max` chamadas por `windowMs` para cada chave. */
export function createRateLimiter(max: number, windowMs: number, now: () => number = Date.now) {
  const hits = new Map<string, number[]>();
  return (key: string): boolean => {
    const t = now();
    const recent = (hits.get(key) ?? []).filter((x) => t - x < windowMs);
    if (recent.length >= max) {
      hits.set(key, recent);
      return false;
    }
    recent.push(t);
    hits.set(key, recent);
    return true;
  };
}
