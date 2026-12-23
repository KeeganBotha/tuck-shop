-- CreateEnum
CREATE TYPE "AccountType" AS ENUM ('ASSET', 'CONTRA_ASSET', 'LIABILITY', 'EQUITY', 'CONTRA_EQUITY', 'REVENUE', 'CONTRA_REVENUE', 'EXPENSE');

-- CreateEnum
CREATE TYPE "Side" AS ENUM ('DEBIT', 'CREDIT');

-- CreateEnum
CREATE TYPE "PeriodStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "CustomerStatus" AS ENUM ('ACTIVE', 'DISABLED');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'EFT', 'ZAPPER');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'VERIFIED', 'REJECTED');

-- CreateEnum
CREATE TYPE "FundsSource" AS ENUM ('CASH_BOX', 'BANK', 'ZAPPER_CLEARING', 'PAYABLE', 'OWNER_PERSONAL');

-- CreateEnum
CREATE TYPE "SaleChannel" AS ENUM ('SELF_SERVICE', 'ADMIN');

-- CreateEnum
CREATE TYPE "StockMoveType" AS ENUM ('OPENING', 'RECEIPT', 'SALE', 'RETURN', 'LOSS', 'OWNER_WITHDRAWAL', 'COUNT_SURPLUS', 'COUNT_SHORTAGE');

-- CreateEnum
CREATE TYPE "RequestStatus" AS ENUM ('OPEN', 'RESOLVED', 'DECLINED');

-- CreateTable
CREATE TABLE "ledger_account" (
    "id" TEXT NOT NULL,
    "code" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "type" "AccountType" NOT NULL,
    "normalSide" "Side" NOT NULL,
    "isControl" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "ledger_account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "period" (
    "id" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "status" "PeriodStatus" NOT NULL DEFAULT 'OPEN',
    "closedAt" TIMESTAMP(3),
    "closedBy" TEXT,

    CONSTRAINT "period_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "journal_entry" (
    "id" TEXT NOT NULL,
    "sequence" SERIAL NOT NULL,
    "eventType" TEXT NOT NULL,
    "sourceType" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "effectiveDate" DATE NOT NULL,
    "postedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorId" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "reason" TEXT,
    "reversalOfId" TEXT,
    "periodId" TEXT NOT NULL,

    CONSTRAINT "journal_entry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "journal_line" (
    "id" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "customerAccountId" TEXT,
    "debitCents" INTEGER NOT NULL DEFAULT 0,
    "creditCents" INTEGER NOT NULL DEFAULT 0,
    "memo" TEXT,

    CONSTRAINT "journal_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_account" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "userId" TEXT,
    "creditLimitCents" INTEGER NOT NULL DEFAULT 0,
    "status" "CustomerStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product" (
    "id" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "size" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "priceCents" INTEGER,
    "lowStockThreshold" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT false,
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_position" (
    "productId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "valueCents" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "stock_position_pkey" PRIMARY KEY ("productId")
);

-- CreateTable
CREATE TABLE "stock_movement" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "type" "StockMoveType" NOT NULL,
    "quantityDelta" INTEGER NOT NULL,
    "valueDeltaCents" INTEGER NOT NULL,
    "sourceType" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "reason" TEXT,
    "effectiveDate" DATE NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_movement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "contact" TEXT,

    CONSTRAINT "supplier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_receipt" (
    "id" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "invoiceRef" TEXT NOT NULL,
    "receivedOn" DATE NOT NULL,
    "fundsSource" "FundsSource" NOT NULL,
    "directCostCents" INTEGER NOT NULL DEFAULT 0,
    "totalCents" INTEGER NOT NULL,
    "actorId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,

    CONSTRAINT "stock_receipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_receipt_line" (
    "id" TEXT NOT NULL,
    "receiptId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "packs" INTEGER NOT NULL,
    "unitsPerPack" INTEGER NOT NULL,
    "quantity" INTEGER NOT NULL,
    "lineCostCents" INTEGER NOT NULL,
    "allocatedCostCents" INTEGER NOT NULL,

    CONSTRAINT "stock_receipt_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale" (
    "id" TEXT NOT NULL,
    "customerAccountId" TEXT,
    "channel" "SaleChannel" NOT NULL,
    "actorId" TEXT NOT NULL,
    "totalCents" INTEGER NOT NULL,
    "costCents" INTEGER NOT NULL,
    "prepaidAppliedCents" INTEGER NOT NULL DEFAULT 0,
    "receivableCents" INTEGER NOT NULL DEFAULT 0,
    "paidDirectCents" INTEGER NOT NULL DEFAULT 0,
    "paidDirectMethod" "PaymentMethod",
    "idempotencyKey" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "effectiveDate" DATE NOT NULL,
    "postedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sale_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_line" (
    "id" TEXT NOT NULL,
    "saleId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "nameSnapshot" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPriceCents" INTEGER NOT NULL,
    "lineTotalCents" INTEGER NOT NULL,
    "costCents" INTEGER NOT NULL,

    CONSTRAINT "sale_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_return" (
    "id" TEXT NOT NULL,
    "saleId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "refundTo" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sale_return_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_return_line" (
    "id" TEXT NOT NULL,
    "returnId" TEXT NOT NULL,
    "saleLineId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "costCents" INTEGER NOT NULL,
    "restocked" BOOLEAN NOT NULL,

    CONSTRAINT "sale_return_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_refund" (
    "id" TEXT NOT NULL,
    "customerAccountId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "paidFrom" "FundsSource" NOT NULL,
    "reason" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_refund_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "correction_request" (
    "id" TEXT NOT NULL,
    "customerAccountId" TEXT NOT NULL,
    "saleId" TEXT,
    "paymentId" TEXT,
    "message" TEXT NOT NULL,
    "status" "RequestStatus" NOT NULL DEFAULT 'OPEN',
    "resolution" TEXT,
    "resolvedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "correction_request_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment" (
    "id" TEXT NOT NULL,
    "customerAccountId" TEXT NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "reference" TEXT,
    "claimedOn" DATE NOT NULL,
    "note" TEXT,
    "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "submittedById" TEXT NOT NULL,
    "verifiedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionReason" TEXT,
    "externalRef" TEXT,
    "idempotencyKey" TEXT NOT NULL,

    CONSTRAINT "payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_event" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "feeCents" INTEGER NOT NULL DEFAULT 0,
    "fromSource" "FundsSource",
    "toSource" "FundsSource",
    "expenseCode" INTEGER,
    "supplierId" TEXT,
    "description" TEXT NOT NULL,
    "effectiveDate" DATE NOT NULL,
    "actorId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,

    CONSTRAINT "cash_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_count" (
    "id" TEXT NOT NULL,
    "countedOn" DATE NOT NULL,
    "actorId" TEXT NOT NULL,
    "approvedById" TEXT,
    "lines" JSONB NOT NULL,
    "status" TEXT NOT NULL,

    CONSTRAINT "stock_count_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reconciliation" (
    "id" TEXT NOT NULL,
    "accountCode" INTEGER NOT NULL,
    "statementDate" DATE NOT NULL,
    "observedCents" INTEGER NOT NULL,
    "bookCents" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "note" TEXT,
    "adjustmentEntryId" TEXT,
    "actorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reconciliation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "opening_balance" (
    "id" TEXT NOT NULL DEFAULT 'opening',
    "asOfDate" DATE NOT NULL,
    "entryId" TEXT NOT NULL,
    "approvedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "opening_balance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shop_settings" (
    "id" TEXT NOT NULL DEFAULT 'settings',
    "eftInstructions" TEXT NOT NULL DEFAULT '',
    "cashInstructions" TEXT NOT NULL DEFAULT '',
    "zapperInstructions" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "shop_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_event" (
    "id" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "metadata" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_event_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ledger_account_code_key" ON "ledger_account"("code");

-- CreateIndex
CREATE UNIQUE INDEX "period_startDate_key" ON "period"("startDate");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entry_sequence_key" ON "journal_entry"("sequence");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entry_idempotencyKey_key" ON "journal_entry"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entry_reversalOfId_key" ON "journal_entry"("reversalOfId");

-- CreateIndex
CREATE INDEX "journal_entry_effectiveDate_idx" ON "journal_entry"("effectiveDate");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entry_sourceType_sourceId_eventType_key" ON "journal_entry"("sourceType", "sourceId", "eventType");

-- CreateIndex
CREATE INDEX "journal_line_accountId_entryId_idx" ON "journal_line"("accountId", "entryId");

-- CreateIndex
CREATE INDEX "journal_line_customerAccountId_idx" ON "journal_line"("customerAccountId");

-- CreateIndex
CREATE UNIQUE INDEX "customer_account_email_key" ON "customer_account"("email");

-- CreateIndex
CREATE UNIQUE INDEX "customer_account_userId_key" ON "customer_account"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "product_sku_key" ON "product"("sku");

-- CreateIndex
CREATE INDEX "stock_movement_productId_createdAt_idx" ON "stock_movement"("productId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_name_key" ON "supplier"("name");

-- CreateIndex
CREATE UNIQUE INDEX "stock_receipt_idempotencyKey_key" ON "stock_receipt"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "stock_receipt_supplierId_invoiceRef_key" ON "stock_receipt"("supplierId", "invoiceRef");

-- CreateIndex
CREATE UNIQUE INDEX "sale_idempotencyKey_key" ON "sale"("idempotencyKey");

-- CreateIndex
CREATE INDEX "sale_customerAccountId_postedAt_idx" ON "sale"("customerAccountId", "postedAt");

-- CreateIndex
CREATE UNIQUE INDEX "sale_return_idempotencyKey_key" ON "sale_return"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "customer_refund_idempotencyKey_key" ON "customer_refund"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "payment_idempotencyKey_key" ON "payment"("idempotencyKey");

-- CreateIndex
CREATE INDEX "payment_status_claimedOn_idx" ON "payment"("status", "claimedOn");

-- CreateIndex
CREATE UNIQUE INDEX "payment_method_externalRef_key" ON "payment"("method", "externalRef");

-- CreateIndex
CREATE UNIQUE INDEX "cash_event_idempotencyKey_key" ON "cash_event"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "opening_balance_entryId_key" ON "opening_balance"("entryId");

-- CreateIndex
CREATE INDEX "audit_event_entity_entityId_idx" ON "audit_event"("entity", "entityId");

-- AddForeignKey
ALTER TABLE "journal_entry" ADD CONSTRAINT "journal_entry_reversalOfId_fkey" FOREIGN KEY ("reversalOfId") REFERENCES "journal_entry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entry" ADD CONSTRAINT "journal_entry_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "period"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_line" ADD CONSTRAINT "journal_line_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "journal_entry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_line" ADD CONSTRAINT "journal_line_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "ledger_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_line" ADD CONSTRAINT "journal_line_customerAccountId_fkey" FOREIGN KEY ("customerAccountId") REFERENCES "customer_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_position" ADD CONSTRAINT "stock_position_productId_fkey" FOREIGN KEY ("productId") REFERENCES "product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_productId_fkey" FOREIGN KEY ("productId") REFERENCES "product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_receipt" ADD CONSTRAINT "stock_receipt_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_receipt_line" ADD CONSTRAINT "stock_receipt_line_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "stock_receipt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_receipt_line" ADD CONSTRAINT "stock_receipt_line_productId_fkey" FOREIGN KEY ("productId") REFERENCES "product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale" ADD CONSTRAINT "sale_customerAccountId_fkey" FOREIGN KEY ("customerAccountId") REFERENCES "customer_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_line" ADD CONSTRAINT "sale_line_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_line" ADD CONSTRAINT "sale_line_productId_fkey" FOREIGN KEY ("productId") REFERENCES "product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_return" ADD CONSTRAINT "sale_return_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_return_line" ADD CONSTRAINT "sale_return_line_returnId_fkey" FOREIGN KEY ("returnId") REFERENCES "sale_return"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_return_line" ADD CONSTRAINT "sale_return_line_saleLineId_fkey" FOREIGN KEY ("saleLineId") REFERENCES "sale_line"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_refund" ADD CONSTRAINT "customer_refund_customerAccountId_fkey" FOREIGN KEY ("customerAccountId") REFERENCES "customer_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "correction_request" ADD CONSTRAINT "correction_request_customerAccountId_fkey" FOREIGN KEY ("customerAccountId") REFERENCES "customer_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "correction_request" ADD CONSTRAINT "correction_request_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "correction_request" ADD CONSTRAINT "correction_request_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment" ADD CONSTRAINT "payment_customerAccountId_fkey" FOREIGN KEY ("customerAccountId") REFERENCES "customer_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_event" ADD CONSTRAINT "cash_event_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reconciliation" ADD CONSTRAINT "reconciliation_adjustmentEntryId_fkey" FOREIGN KEY ("adjustmentEntryId") REFERENCES "journal_entry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opening_balance" ADD CONSTRAINT "opening_balance_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "journal_entry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ============================================================================
-- Raw-SQL integrity (SPEC "Entities & schema", items 1–7; Exception E3).
-- Prisma does not model checks or triggers: never "fix" drift by dropping them.
-- Column names are Prisma's camelCase identifiers, quoted.
-- ============================================================================

-- 1. A journal line is exactly one-sided: one side > 0, the other = 0.
ALTER TABLE "journal_line" ADD CONSTRAINT "journal_line_one_side_check"
  CHECK (("debitCents" > 0 AND "creditCents" = 0) OR ("creditCents" > 0 AND "debitCents" = 0));

-- 2. Every journal entry is balanced and has at least two lines — checked at
--    COMMIT (deferred constraint trigger) so a header and its lines can be
--    written in any order inside the transaction. A header with no lines fails.
CREATE OR REPLACE FUNCTION tuckshop_check_entry_balanced() RETURNS trigger AS $$
DECLARE
  v_entry_id text;
  v_count int;
  v_debits bigint;
  v_credits bigint;
BEGIN
  IF TG_TABLE_NAME = 'journal_line' THEN
    v_entry_id := NEW."entryId";
  ELSE
    v_entry_id := NEW.id;
  END IF;

  SELECT count(*), coalesce(sum("debitCents"), 0), coalesce(sum("creditCents"), 0)
    INTO v_count, v_debits, v_credits
    FROM "journal_line" WHERE "entryId" = v_entry_id;

  IF v_count < 2 THEN
    RAISE EXCEPTION 'journal entry % has % line(s); at least 2 required', v_entry_id, v_count
      USING ERRCODE = 'check_violation';
  END IF;
  IF v_debits <> v_credits THEN
    RAISE EXCEPTION 'journal entry % is unbalanced: debits % <> credits %', v_entry_id, v_debits, v_credits
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER "journal_entry_balanced"
  AFTER INSERT ON "journal_entry"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION tuckshop_check_entry_balanced();

CREATE CONSTRAINT TRIGGER "journal_line_balanced"
  AFTER INSERT ON "journal_line"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION tuckshop_check_entry_balanced();

-- 3. Lines on the customer control accounts (1100 receivable, 2100
--    prepayments) must name a customer; lines on any other account must not.
CREATE OR REPLACE FUNCTION tuckshop_check_line_customer() RETURNS trigger AS $$
DECLARE
  v_code int;
BEGIN
  SELECT "code" INTO v_code FROM "ledger_account" WHERE "id" = NEW."accountId";
  IF v_code IN (1100, 2100) THEN
    IF NEW."customerAccountId" IS NULL THEN
      RAISE EXCEPTION 'journal line on control account % requires a customerAccountId', v_code
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF NEW."customerAccountId" IS NOT NULL THEN
    RAISE EXCEPTION 'journal line on account % must not carry a customerAccountId', v_code
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "journal_line_customer"
  BEFORE INSERT ON "journal_line"
  FOR EACH ROW EXECUTE FUNCTION tuckshop_check_line_customer();

-- 4. Posted rows are immutable: corrections are always NEW rows (reversals,
--    returns). UPDATE or DELETE on these tables fails at the database.
CREATE OR REPLACE FUNCTION tuckshop_reject_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% rows are immutable (% rejected): post a correcting entry instead', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'integrity_constraint_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "journal_entry_immutable" BEFORE UPDATE OR DELETE ON "journal_entry"
  FOR EACH ROW EXECUTE FUNCTION tuckshop_reject_mutation();
CREATE TRIGGER "journal_line_immutable" BEFORE UPDATE OR DELETE ON "journal_line"
  FOR EACH ROW EXECUTE FUNCTION tuckshop_reject_mutation();
CREATE TRIGGER "stock_movement_immutable" BEFORE UPDATE OR DELETE ON "stock_movement"
  FOR EACH ROW EXECUTE FUNCTION tuckshop_reject_mutation();
CREATE TRIGGER "sale_immutable" BEFORE UPDATE OR DELETE ON "sale"
  FOR EACH ROW EXECUTE FUNCTION tuckshop_reject_mutation();
CREATE TRIGGER "sale_line_immutable" BEFORE UPDATE OR DELETE ON "sale_line"
  FOR EACH ROW EXECUTE FUNCTION tuckshop_reject_mutation();
CREATE TRIGGER "sale_return_immutable" BEFORE UPDATE OR DELETE ON "sale_return"
  FOR EACH ROW EXECUTE FUNCTION tuckshop_reject_mutation();
CREATE TRIGGER "sale_return_line_immutable" BEFORE UPDATE OR DELETE ON "sale_return_line"
  FOR EACH ROW EXECUTE FUNCTION tuckshop_reject_mutation();

-- 5. No entry may be inserted into a CLOSED period, and an entry's effective
--    date must fall inside its period (so a backdated correction cannot be
--    smuggled into the open period under a closed-month date).
CREATE OR REPLACE FUNCTION tuckshop_check_entry_period() RETURNS trigger AS $$
DECLARE
  v_status "PeriodStatus";
  v_start date;
  v_end date;
BEGIN
  SELECT "status", "startDate", "endDate" INTO v_status, v_start, v_end
    FROM "period" WHERE "id" = NEW."periodId";
  IF v_status IS NULL THEN
    RAISE EXCEPTION 'journal entry % references unknown period %', NEW.id, NEW."periodId"
      USING ERRCODE = 'foreign_key_violation';
  END IF;
  IF v_status = 'CLOSED' THEN
    RAISE EXCEPTION 'period % to % is closed; post the correction in the open period', v_start, v_end
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."effectiveDate" < v_start OR NEW."effectiveDate" > v_end THEN
    RAISE EXCEPTION 'effective date % is outside period % to %', NEW."effectiveDate", v_start, v_end
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "journal_entry_period_open"
  BEFORE INSERT ON "journal_entry"
  FOR EACH ROW EXECUTE FUNCTION tuckshop_check_entry_period();

-- 6. No negative stock; an empty position carries no value.
ALTER TABLE "stock_position" ADD CONSTRAINT "stock_position_non_negative_check"
  CHECK ("quantity" >= 0 AND "valueCents" >= 0);
ALTER TABLE "stock_position" ADD CONSTRAINT "stock_position_empty_is_worthless_check"
  CHECK ("quantity" > 0 OR "valueCents" = 0);

-- 7. Money and quantity columns that must be positive (or non-negative), plus
--    the arithmetic identities between them.
ALTER TABLE "customer_account" ADD CONSTRAINT "customer_account_limit_check"
  CHECK ("creditLimitCents" >= 0);

ALTER TABLE "product" ADD CONSTRAINT "product_price_positive_check"
  CHECK ("priceCents" IS NULL OR "priceCents" > 0);
ALTER TABLE "product" ADD CONSTRAINT "product_active_needs_price_check"
  CHECK ("active" = false OR "priceCents" IS NOT NULL);
ALTER TABLE "product" ADD CONSTRAINT "product_low_stock_check"
  CHECK ("lowStockThreshold" >= 0);

ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_nonzero_check"
  CHECK ("quantityDelta" <> 0);

ALTER TABLE "stock_receipt" ADD CONSTRAINT "stock_receipt_amounts_check"
  CHECK ("directCostCents" >= 0 AND "totalCents" >= 0);
ALTER TABLE "stock_receipt_line" ADD CONSTRAINT "stock_receipt_line_amounts_check"
  CHECK ("packs" > 0 AND "unitsPerPack" > 0 AND "quantity" = "packs" * "unitsPerPack"
         AND "lineCostCents" >= 0 AND "allocatedCostCents" >= 0);

ALTER TABLE "sale" ADD CONSTRAINT "sale_amounts_check"
  CHECK ("totalCents" > 0 AND "costCents" >= 0
         AND "prepaidAppliedCents" >= 0 AND "receivableCents" >= 0 AND "paidDirectCents" >= 0
         AND "prepaidAppliedCents" + "receivableCents" + "paidDirectCents" = "totalCents");
ALTER TABLE "sale" ADD CONSTRAINT "sale_direct_method_check"
  CHECK (("paidDirectCents" = 0) = ("paidDirectMethod" IS NULL));
ALTER TABLE "sale_line" ADD CONSTRAINT "sale_line_amounts_check"
  CHECK ("quantity" > 0 AND "unitPriceCents" > 0
         AND "lineTotalCents" = "quantity" * "unitPriceCents" AND "costCents" >= 0);

ALTER TABLE "payment" ADD CONSTRAINT "payment_amount_positive_check"
  CHECK ("amountCents" > 0);
ALTER TABLE "sale_return_line" ADD CONSTRAINT "sale_return_line_amounts_check"
  CHECK ("quantity" > 0 AND "amountCents" >= 0 AND "costCents" >= 0);
ALTER TABLE "customer_refund" ADD CONSTRAINT "customer_refund_amount_positive_check"
  CHECK ("amountCents" > 0);
ALTER TABLE "cash_event" ADD CONSTRAINT "cash_event_amounts_check"
  CHECK ("amountCents" > 0 AND "feeCents" >= 0);
