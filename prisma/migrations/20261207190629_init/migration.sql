-- CreateEnum
CREATE TYPE "transaction_type" AS ENUM ('INCOME', 'EXPENSE');

-- CreateEnum
CREATE TYPE "budget_group" AS ENUM ('TITHE', 'NEEDS', 'LIFESTYLE', 'GOALS');

-- CreateEnum
CREATE TYPE "payment_method" AS ENUM ('PIX', 'DEBIT', 'CREDIT_CARD', 'CASH');

-- CreateEnum
CREATE TYPE "transaction_status" AS ENUM ('PENDING', 'PAID');

-- CreateEnum
CREATE TYPE "goal_status" AS ENUM ('ACTIVE', 'COMPLETED');

-- CreateEnum
CREATE TYPE "debt_status" AS ENUM ('OPEN', 'PAID');

-- CreateEnum
CREATE TYPE "income_source" AS ENUM ('FIXED_SALARY', 'EXTRA_INCOME');

-- CreateEnum
CREATE TYPE "income_target_mode" AS ENUM ('FIXED_AMOUNT', 'PERCENT_OF_SALARY');

-- CreateEnum
CREATE TYPE "recurrence_frequency" AS ENUM ('MONTHLY', 'ANNUAL');

-- CreateTable
CREATE TABLE "categories" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "default_budget_group" "budget_group" NOT NULL,
    "monthly_limit_cents" INTEGER,
    "strict_limit" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "credit_cards" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "limit_cents" INTEGER NOT NULL,
    "closing_day" SMALLINT NOT NULL,
    "due_day" SMALLINT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "credit_cards_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recurring_rules" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "category_id" UUID,
    "linked_goal_id" UUID,
    "title" TEXT NOT NULL,
    "amount_cents" INTEGER NOT NULL,
    "type" "transaction_type" NOT NULL,
    "budget_group" "budget_group" NOT NULL,
    "payment_method" "payment_method" NOT NULL,
    "day_of_month" SMALLINT NOT NULL,
    "frequency" "recurrence_frequency" NOT NULL DEFAULT 'MONTHLY',
    "reference_month" SMALLINT,
    "is_sinking_fund" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "recurring_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "financial_goals" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "target_amount_cents" INTEGER NOT NULL,
    "current_amount_cents" INTEGER NOT NULL DEFAULT 0,
    "monthly_contribution_cents" INTEGER NOT NULL DEFAULT 0,
    "status" "goal_status" NOT NULL DEFAULT 'ACTIVE',
    "is_emergency_fund" BOOLEAN NOT NULL DEFAULT false,
    "is_sinking_fund_goal" BOOLEAN NOT NULL DEFAULT false,
    "is_target_auto" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "financial_goals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "debts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "creditor" TEXT NOT NULL,
    "total_amount_cents" INTEGER NOT NULL,
    "installment_amount_cents" INTEGER NOT NULL,
    "total_installments" INTEGER NOT NULL,
    "paid_installments" INTEGER NOT NULL DEFAULT 0,
    "due_day" SMALLINT NOT NULL,
    "start_competence" CHAR(7) NOT NULL,
    "status" "debt_status" NOT NULL DEFAULT 'OPEN',

    CONSTRAINT "debts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "extra_income_goals" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "target_mode" "income_target_mode" NOT NULL,
    "target_amount_cents" INTEGER,
    "target_percentage" DECIMAL(5,2),
    "target_projects_count" SMALLINT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "extra_income_goals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_settings" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "min_safety_margin_cents" INTEGER NOT NULL DEFAULT 0,
    "min_emergency_months" SMALLINT NOT NULL DEFAULT 3,
    "max_installment_commitment_pct" SMALLINT NOT NULL DEFAULT 30,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transactions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "category_id" UUID,
    "card_id" UUID,
    "recurring_rule_id" UUID,
    "goal_id" UUID,
    "debt_id" UUID,
    "refund_of_transaction_id" UUID,
    "funded_by_transaction_id" UUID,
    "title" TEXT NOT NULL,
    "amount_cents" INTEGER NOT NULL,
    "type" "transaction_type" NOT NULL,
    "budget_group" "budget_group" NOT NULL,
    "payment_method" "payment_method" NOT NULL,
    "income_source" "income_source",
    "competence" CHAR(7) NOT NULL,
    "end_competence" CHAR(7),
    "due_date" DATE NOT NULL,
    "status" "transaction_status" NOT NULL DEFAULT 'PENDING',
    "incide_dizimo" BOOLEAN NOT NULL DEFAULT false,
    "incide_alocacao" BOOLEAN NOT NULL DEFAULT false,
    "is_manual_override" BOOLEAN NOT NULL DEFAULT false,
    "installment_group_id" UUID,
    "installment_current" SMALLINT,
    "installment_total" SMALLINT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transactions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "categories_user_id_idx" ON "categories"("user_id");

-- CreateIndex
CREATE INDEX "credit_cards_user_id_idx" ON "credit_cards"("user_id");

-- CreateIndex
CREATE INDEX "recurring_rules_user_id_idx" ON "recurring_rules"("user_id");

-- CreateIndex
CREATE INDEX "financial_goals_user_id_idx" ON "financial_goals"("user_id");

-- CreateIndex
CREATE INDEX "debts_user_id_idx" ON "debts"("user_id");

-- CreateIndex
CREATE INDEX "extra_income_goals_user_id_idx" ON "extra_income_goals"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_settings_user_id_key" ON "user_settings"("user_id");

-- CreateIndex
CREATE INDEX "transactions_user_id_competence_idx" ON "transactions"("user_id", "competence");

-- CreateIndex
CREATE INDEX "transactions_card_id_status_idx" ON "transactions"("card_id", "status");

-- AddForeignKey
ALTER TABLE "recurring_rules" ADD CONSTRAINT "recurring_rules_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_rules" ADD CONSTRAINT "recurring_rules_linked_goal_id_fkey" FOREIGN KEY ("linked_goal_id") REFERENCES "financial_goals"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_card_id_fkey" FOREIGN KEY ("card_id") REFERENCES "credit_cards"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_recurring_rule_id_fkey" FOREIGN KEY ("recurring_rule_id") REFERENCES "recurring_rules"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_goal_id_fkey" FOREIGN KEY ("goal_id") REFERENCES "financial_goals"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_debt_id_fkey" FOREIGN KEY ("debt_id") REFERENCES "debts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_refund_of_transaction_id_fkey" FOREIGN KEY ("refund_of_transaction_id") REFERENCES "transactions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_funded_by_transaction_id_fkey" FOREIGN KEY ("funded_by_transaction_id") REFERENCES "transactions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
