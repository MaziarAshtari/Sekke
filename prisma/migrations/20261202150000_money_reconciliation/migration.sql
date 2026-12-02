-- Milestone 4: money module and Blu Bank reconciliation.
-- No money or bank rows could be created before M4, so columns are reshaped freely.

-- Enums
ALTER TYPE "ExpenseOrigin" RENAME TO "MoneyOrigin";
CREATE TYPE "EssentialCategory" AS ENUM ('RENT', 'FOOD', 'BILLS', 'TRANSPORT', 'OTHER');
CREATE TYPE "BankCategory" AS ENUM ('ESSENTIAL', 'FUN', 'INVESTMENT', 'INCOME', 'TRANSFER');
ALTER TYPE "BankImportStatus" ADD VALUE 'CANCELLED';

-- Income
ALTER TABLE "income"
  ADD COLUMN "note" TEXT,
  ADD COLUMN "origin" "MoneyOrigin" NOT NULL DEFAULT 'MANUAL';

-- Expense
ALTER TABLE "expense"
  ADD COLUMN "essential_category" "EssentialCategory",
  ADD COLUMN "reference_amount" DECIMAL(16,2),
  ADD COLUMN "coins_per_percent" DOUBLE PRECISION,
  ALTER COLUMN "description" DROP NOT NULL;

-- Bank import
ALTER TABLE "bank_import"
  ADD COLUMN "imported_count" INTEGER,
  ADD COLUMN "duplicate_count" INTEGER;
CREATE INDEX "bank_import_status_idx" ON "bank_import"("status");

-- Bank transaction
ALTER TABLE "bank_transaction"
  DROP COLUMN "resolved_at",
  DROP COLUMN "category",
  ADD COLUMN "category" "BankCategory" NOT NULL,
  ADD COLUMN "time" TEXT,
  ADD COLUMN "balance" DECIMAL(16,2),
  ADD COLUMN "matched" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "income_id" UUID,
  ADD COLUMN "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
CREATE UNIQUE INDEX "bank_transaction_expense_id_key" ON "bank_transaction"("expense_id");
CREATE UNIQUE INDEX "bank_transaction_income_id_key" ON "bank_transaction"("income_id");
ALTER TABLE "bank_transaction" ADD CONSTRAINT "bank_transaction_income_id_fkey"
  FOREIGN KEY ("income_id") REFERENCES "income"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Hand-written additions (not expressible in schema.prisma)
-- ---------------------------------------------------------------------------

ALTER TABLE "income"
  ADD CONSTRAINT "income_split_valid" CHECK (
    "investment_amount" >= 0 AND "spending_amount" >= 0
    AND "investment_amount" + "spending_amount" = "amount"
  );

ALTER TABLE "expense"
  ADD CONSTRAINT "expense_essential_category" CHECK (("kind" = 'ESSENTIAL') = ("essential_category" IS NOT NULL)),
  ADD CONSTRAINT "expense_fun_terms" CHECK (
    CASE WHEN "kind" = 'FUN'
      THEN "coin_cost" IS NOT NULL AND "coin_cost" >= 0
           AND "reference_amount" IS NOT NULL AND "reference_amount" > 0
           AND "coins_per_percent" IS NOT NULL AND "coins_per_percent" > 0
      ELSE "coin_cost" IS NULL AND "reference_amount" IS NULL
           AND "coins_per_percent" IS NULL AND "baseline" IS NULL
    END
  );

ALTER TABLE "bank_transaction"
  ADD CONSTRAINT "bank_transaction_amount_positive" CHECK ("amount" > 0),
  ADD CONSTRAINT "bank_transaction_single_link" CHECK ("expense_id" IS NULL OR "income_id" IS NULL);

-- Amounts, the income split and the frozen fun-purchase terms never change after creation.
-- Entries can only be soft-deleted (deleted_at) or have their text edited.
CREATE OR REPLACE FUNCTION sekke_income_guard() RETURNS trigger AS $$
BEGIN
  IF NEW.amount IS DISTINCT FROM OLD.amount
     OR NEW.investment_amount IS DISTINCT FROM OLD.investment_amount
     OR NEW.spending_amount IS DISTINCT FROM OLD.spending_amount
     OR NEW.date IS DISTINCT FROM OLD.date THEN
    RAISE EXCEPTION 'Income "%": amount, date and split are frozen after creation', OLD.id
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER income_guard
  BEFORE UPDATE ON "income"
  FOR EACH ROW EXECUTE FUNCTION sekke_income_guard();

CREATE OR REPLACE FUNCTION sekke_expense_guard() RETURNS trigger AS $$
BEGIN
  IF NEW.kind IS DISTINCT FROM OLD.kind
     OR NEW.amount IS DISTINCT FROM OLD.amount
     OR NEW.date IS DISTINCT FROM OLD.date
     OR NEW.baseline IS DISTINCT FROM OLD.baseline
     OR NEW.coin_cost IS DISTINCT FROM OLD.coin_cost
     OR NEW.reference_amount IS DISTINCT FROM OLD.reference_amount
     OR NEW.coins_per_percent IS DISTINCT FROM OLD.coins_per_percent THEN
    RAISE EXCEPTION 'Expense "%": amount, date and coin terms are frozen after creation', OLD.id
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER expense_guard
  BEFORE UPDATE ON "expense"
  FOR EACH ROW EXECUTE FUNCTION sekke_expense_guard();
