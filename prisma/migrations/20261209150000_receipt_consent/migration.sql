-- Consentimento LGPD para enviar comprovantes à Gemini API (RN13)
ALTER TABLE "user_settings" ADD COLUMN "receipt_consent_at" TIMESTAMPTZ;
