-- CreateEnum
CREATE TYPE "debt_payment_method" AS ENUM ('BOLETO', 'CREDIT_CARD');

-- AlterTable
ALTER TABLE "debts" ADD COLUMN     "payment_method" "debt_payment_method" NOT NULL DEFAULT 'BOLETO',
ADD COLUMN     "card_id" UUID,
ADD COLUMN     "down_payment_cents" INTEGER NOT NULL DEFAULT 0;

-- AddForeignKey
ALTER TABLE "debts" ADD CONSTRAINT "debts_card_id_fkey" FOREIGN KEY ("card_id") REFERENCES "credit_cards"("id") ON DELETE SET NULL ON UPDATE CASCADE;
