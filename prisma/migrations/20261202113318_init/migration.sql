-- CreateEnum
CREATE TYPE "LedgerReason" AS ENUM ('SESSION', 'NO_SOCIAL_MEDIA', 'TASK_COMPLETED', 'SLEEP_WAKE', 'SLEEP_BED', 'FULL_DAY_LOGGED', 'LEISURE', 'MONEY', 'FUN_PURCHASE', 'RECONCILIATION', 'CORRECTION');

-- CreateEnum
CREATE TYPE "TimeCategory" AS ENUM ('WORK', 'BREAK', 'WASTE', 'SLEEP', 'LEISURE');

-- CreateEnum
CREATE TYPE "EntrySource" AS ENUM ('TIMER', 'MANUAL', 'AUTO');

-- CreateEnum
CREATE TYPE "TaskStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'DONE', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ExpenseKind" AS ENUM ('ESSENTIAL', 'FUN', 'INVESTMENT');

-- CreateEnum
CREATE TYPE "ExpenseOrigin" AS ENUM ('MANUAL', 'RECONCILIATION');

-- CreateEnum
CREATE TYPE "BankImportStatus" AS ENUM ('PENDING', 'COMPLETED');

-- CreateEnum
CREATE TYPE "BankDirection" AS ENUM ('DEBIT', 'CREDIT');

-- CreateTable
CREATE TABLE "app_user" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "password_hash" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "app_user_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "session" (
    "id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "ip" TEXT,
    "user_agent" TEXT,

    CONSTRAINT "session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "login_attempt" (
    "id" BIGSERIAL NOT NULL,
    "ip" TEXT NOT NULL,
    "success" BOOLEAN NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "login_attempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "settings_version" (
    "id" BIGSERIAL NOT NULL,
    "effective_from" DATE NOT NULL,
    "values" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "settings_version_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ledger_entry" (
    "id" BIGSERIAL NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "day" DATE NOT NULL,
    "delta" DECIMAL(12,2) NOT NULL,
    "reason" "LedgerReason" NOT NULL,
    "note" TEXT,
    "source_type" TEXT,
    "source_id" TEXT,
    "dedupe_key" TEXT,
    "corrects_id" BIGINT,

    CONSTRAINT "ledger_entry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_log" (
    "id" BIGSERIAL NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "action" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" TEXT,
    "before" JSONB,
    "after" JSONB,
    "meta" JSONB,

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "time_entry" (
    "id" UUID NOT NULL,
    "category" "TimeCategory" NOT NULL,
    "source" "EntrySource" NOT NULL,
    "started_at" TIMESTAMPTZ(3) NOT NULL,
    "ended_at" TIMESTAMPTZ(3),
    "planned_minutes" INTEGER,
    "task_id" UUID,
    "summary" TEXT,
    "no_social_media" BOOLEAN,
    "parent_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "time_entry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "task" (
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "notes" TEXT,
    "estimate_minutes" INTEGER NOT NULL,
    "status" "TaskStatus" NOT NULL DEFAULT 'OPEN',
    "completed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "task_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "income" (
    "id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "amount" DECIMAL(16,2) NOT NULL,
    "source" TEXT NOT NULL,
    "investment_amount" DECIMAL(16,2) NOT NULL,
    "spending_amount" DECIMAL(16,2) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "income_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expense" (
    "id" UUID NOT NULL,
    "kind" "ExpenseKind" NOT NULL,
    "origin" "ExpenseOrigin" NOT NULL DEFAULT 'MANUAL',
    "date" DATE NOT NULL,
    "amount" DECIMAL(16,2) NOT NULL,
    "baseline" DECIMAL(16,2),
    "description" TEXT NOT NULL,
    "coin_cost" DECIMAL(12,2),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "expense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bank_column_mapping" (
    "bank" TEXT NOT NULL,
    "mapping" JSONB NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "bank_column_mapping_pkey" PRIMARY KEY ("bank")
);

-- CreateTable
CREATE TABLE "bank_import" (
    "id" UUID NOT NULL,
    "file_name" TEXT NOT NULL,
    "status" "BankImportStatus" NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(3),

    CONSTRAINT "bank_import_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bank_transaction" (
    "id" UUID NOT NULL,
    "import_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "amount" DECIMAL(16,2) NOT NULL,
    "direction" "BankDirection" NOT NULL,
    "description" TEXT,
    "fingerprint" TEXT NOT NULL,
    "expense_id" UUID,
    "category" "ExpenseKind",
    "resolved_at" TIMESTAMPTZ(3),

    CONSTRAINT "bank_transaction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "session_expires_at_idx" ON "session"("expires_at");

-- CreateIndex
CREATE INDEX "login_attempt_ip_created_at_idx" ON "login_attempt"("ip", "created_at");

-- CreateIndex
CREATE INDEX "login_attempt_created_at_idx" ON "login_attempt"("created_at");

-- CreateIndex
CREATE INDEX "settings_version_effective_from_created_at_idx" ON "settings_version"("effective_from", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_entry_dedupe_key_key" ON "ledger_entry"("dedupe_key");

-- CreateIndex
CREATE INDEX "ledger_entry_day_idx" ON "ledger_entry"("day");

-- CreateIndex
CREATE INDEX "ledger_entry_source_type_source_id_idx" ON "ledger_entry"("source_type", "source_id");

-- CreateIndex
CREATE INDEX "audit_log_at_idx" ON "audit_log"("at");

-- CreateIndex
CREATE INDEX "audit_log_entity_type_entity_id_idx" ON "audit_log"("entity_type", "entity_id");

-- CreateIndex
CREATE INDEX "time_entry_started_at_idx" ON "time_entry"("started_at");

-- CreateIndex
CREATE INDEX "time_entry_task_id_idx" ON "time_entry"("task_id");

-- CreateIndex
CREATE INDEX "task_status_idx" ON "task"("status");

-- CreateIndex
CREATE INDEX "income_date_idx" ON "income"("date");

-- CreateIndex
CREATE INDEX "expense_date_idx" ON "expense"("date");

-- CreateIndex
CREATE INDEX "expense_kind_idx" ON "expense"("kind");

-- CreateIndex
CREATE UNIQUE INDEX "bank_transaction_fingerprint_key" ON "bank_transaction"("fingerprint");

-- CreateIndex
CREATE INDEX "bank_transaction_import_id_idx" ON "bank_transaction"("import_id");

-- CreateIndex
CREATE INDEX "bank_transaction_date_idx" ON "bank_transaction"("date");

-- AddForeignKey
ALTER TABLE "time_entry" ADD CONSTRAINT "time_entry_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "task"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_transaction" ADD CONSTRAINT "bank_transaction_import_id_fkey" FOREIGN KEY ("import_id") REFERENCES "bank_import"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_transaction" ADD CONSTRAINT "bank_transaction_expense_id_fkey" FOREIGN KEY ("expense_id") REFERENCES "expense"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Hand-written additions (not expressible in schema.prisma)
-- ---------------------------------------------------------------------------

-- Append-only tables: block UPDATE, DELETE and TRUNCATE at the database level.
CREATE OR REPLACE FUNCTION sekke_prevent_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Table "%" is append-only: % is not allowed', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_log_no_update_delete
  BEFORE UPDATE OR DELETE ON "audit_log"
  FOR EACH ROW EXECUTE FUNCTION sekke_prevent_mutation();
CREATE TRIGGER audit_log_no_truncate
  BEFORE TRUNCATE ON "audit_log"
  FOR EACH STATEMENT EXECUTE FUNCTION sekke_prevent_mutation();

CREATE TRIGGER ledger_entry_no_update_delete
  BEFORE UPDATE OR DELETE ON "ledger_entry"
  FOR EACH ROW EXECUTE FUNCTION sekke_prevent_mutation();
CREATE TRIGGER ledger_entry_no_truncate
  BEFORE TRUNCATE ON "ledger_entry"
  FOR EACH STATEMENT EXECUTE FUNCTION sekke_prevent_mutation();

CREATE TRIGGER settings_version_no_update_delete
  BEFORE UPDATE OR DELETE ON "settings_version"
  FOR EACH ROW EXECUTE FUNCTION sekke_prevent_mutation();
CREATE TRIGGER settings_version_no_truncate
  BEFORE TRUNCATE ON "settings_version"
  FOR EACH STATEMENT EXECUTE FUNCTION sekke_prevent_mutation();

-- Only one running timer at a time.
CREATE UNIQUE INDEX "time_entry_one_running"
  ON "time_entry" ((true))
  WHERE "ended_at" IS NULL AND "deleted_at" IS NULL;

-- Sanity checks.
ALTER TABLE "time_entry"
  ADD CONSTRAINT "time_entry_end_after_start" CHECK ("ended_at" IS NULL OR "ended_at" >= "started_at");
ALTER TABLE "task"
  ADD CONSTRAINT "task_estimate_positive" CHECK ("estimate_minutes" > 0);
ALTER TABLE "income"
  ADD CONSTRAINT "income_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "expense"
  ADD CONSTRAINT "expense_amount_positive" CHECK ("amount" > 0),
  ADD CONSTRAINT "expense_baseline_range" CHECK ("baseline" IS NULL OR ("baseline" >= 0 AND "baseline" <= "amount"));
ALTER TABLE "app_user"
  ADD CONSTRAINT "app_user_singleton" CHECK ("id" = 1);
