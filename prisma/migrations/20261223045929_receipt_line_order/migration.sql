-- Receipt lines keep their input order (direct-cost ties resolve by it).
-- AlterTable
ALTER TABLE "stock_receipt_line" ADD COLUMN     "lineNo" INTEGER NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "stock_receipt_line_receiptId_lineNo_key" ON "stock_receipt_line"("receiptId", "lineNo");

