"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { createRateLimiter, parseReceiptJson, validateReceiptFile, type ReceiptData } from "@/lib/receipt";
import { normalizeTitle } from "@/lib/engines/spending-engine";
import { requireUserId } from "@/server/auth";
import type { ActionResult } from "@/server/transactions";

const allow = createRateLimiter(6, 60_000);

const PROMPT = `Você lê comprovantes de pagamento e notas fiscais brasileiras.
Extraia: amount (valor total pago, número em reais, ponto decimal), date (data do pagamento ou da compra, AAAA-MM-DD),
merchant (estabelecimento ou recebedor, curto) e method (PIX, DEBIT, CREDIT_CARD ou CASH).
Use null em qualquer campo de que não tenha certeza. Não invente valores.`;

const RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    amount: { type: "NUMBER", nullable: true },
    date: { type: "STRING", nullable: true },
    merchant: { type: "STRING", nullable: true },
    method: { type: "STRING", nullable: true, enum: ["PIX", "DEBIT", "CREDIT_CARD", "CASH"] },
  },
};

/** RN13 / RNF03: registra o consentimento LGPD para enviar comprovantes à Gemini API. */
export async function grantReceiptConsentAction(): Promise<ActionResult> {
  const userId = await requireUserId();
  await prisma.userSettings.update({ where: { userId }, data: { receiptConsentAt: new Date() } });
  revalidatePath("/", "layout");
  return { ok: true };
}

export type ReadReceiptResult = { ok: true; data: ReceiptData & { categoryId: string | null } } | { ok: false; error: string };

const MANUAL = "Preencha os dados manualmente.";

/**
 * Lê um comprovante (imagem ou PDF) com a Gemini API, só em memória: o arquivo não é gravado
 * em disco nem no banco. Qualquer falha devolve erro para o app cair no preenchimento manual.
 */
export async function readReceiptAction(formData: FormData): Promise<ReadReceiptResult> {
  const userId = await requireUserId();

  const settings = await prisma.userSettings.findUnique({ where: { userId }, select: { receiptConsentAt: true } });
  if (!settings?.receiptConsentAt) return { ok: false, error: "Autorize o envio do comprovante antes de ler." };

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return { ok: false, error: `A leitura automática não está configurada. ${MANUAL}` };

  const file = formData.get("file");
  if (!(file instanceof File)) return { ok: false, error: "Nenhum arquivo enviado." };
  const invalid = validateReceiptFile(file);
  if (invalid) return { ok: false, error: invalid };

  if (!allow(userId)) return { ok: false, error: "Muitas leituras seguidas. Aguarde um minuto e tente de novo." };

  // O Google aposenta modelos com frequência: tenta o configurado e, se o modelo não existir
  // ou não estiver liberado para a chave (404/403), cai para o próximo da lista.
  const models = [process.env.GEMINI_MODEL, "gemini-3.1-flash-lite", "gemini-2.5-flash", "gemini-3.5-flash"].filter(
    (m, i, all): m is string => Boolean(m) && all.indexOf(m) === i,
  );
  try {
    const bytes = Buffer.from(await file.arrayBuffer());
    const payload = JSON.stringify({
      contents: [{ parts: [{ text: PROMPT }, { inline_data: { mime_type: file.type, data: bytes.toString("base64") } }] }],
      generationConfig: { temperature: 0, responseMimeType: "application/json", responseSchema: RESPONSE_SCHEMA },
    });

    for (const model of models) {
      let res: Response;
      try {
        res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
          body: payload,
          signal: AbortSignal.timeout(20_000),
        });
      } catch (e) {
        // Tempo esgotado ou rede: registra e tenta o próximo modelo.
        console.error(`[receipt] ${model} -> ${e instanceof Error ? e.message : e}`);
        continue;
      }
      if (res.ok) {
        const body = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
        const data = parseReceiptJson(body.candidates?.[0]?.content?.parts?.[0]?.text ?? "");
        if (!data) return { ok: false, error: `Não identifiquei os dados com segurança. ${MANUAL}` };
        return { ok: true, data: { ...data, categoryId: await suggestCategory(userId, data.merchant) } };
      }
      // Só status e mensagem do Google no log do servidor: nunca o arquivo nem a chave.
      const detail = await res.text().then((t) => t.slice(0, 300)).catch(() => "");
      console.error(`[receipt] ${model} -> HTTP ${res.status} ${detail}`);
      if (res.status === 429) return { ok: false, error: `O serviço de leitura está no limite agora. ${MANUAL}` };
      if (res.status === 400 || res.status === 401) {
        return { ok: false, error: /API key/i.test(detail) ? `A chave da Gemini API é inválida. ${MANUAL}` : `Não consegui ler o comprovante. ${MANUAL}` };
      }
      if (res.status !== 404 && res.status !== 403) break; // outro erro: tentar outro modelo não ajuda
    }
    return { ok: false, error: `Não consegui ler o comprovante. ${MANUAL}` };
  } catch (e) {
    console.error("[receipt] falha de rede ou tempo esgotado:", e instanceof Error ? e.message : e);
    return { ok: false, error: `Não consegui ler o comprovante. ${MANUAL}` };
  }
}

/** Sugere a categoria pelo histórico do mesmo estabelecimento (título normalizado). */
async function suggestCategory(userId: string, merchant: string | null): Promise<string | null> {
  if (!merchant) return null;
  const key = normalizeTitle(merchant);
  const recent = await prisma.transaction.findMany({
    where: { userId, type: "EXPENSE", categoryId: { not: null } },
    orderBy: { createdAt: "desc" },
    take: 300,
    select: { title: true, categoryId: true },
  });
  return recent.find((t) => normalizeTitle(t.title) === key)?.categoryId ?? null;
}
