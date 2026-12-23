import "server-only";
import { todayInAppTz } from "@/lib/server/dates";
import { DomainError } from "@/lib/server/domain-error";
import { verifyAdmin } from "@/lib/server/session";
import { autocommit, isUniqueViolation, withSerializableTx, withUniqueRetry } from "@/lib/server/tx";
import type { IsoDate } from "@/lib/shared/dates";
import { insertAuditEvent } from "@/app/(app)/admin/_data/audit.provider";
import { findEntryByKey, findEntryIdsBySource } from "@/app/(app)/admin/accounting/_data/ledger.provider";
import { listSuppliers, type SupplierDto } from "@/app/(app)/admin/suppliers/_data/suppliers.provider";
import {
  applyCountShortage,
  applyCountSurplus,
  receiveStock,
  recordLoss,
  recordOwnerWithdrawal,
} from "./inventory.engine";
import { findPosition, findReceiptByKey } from "./inventory.provider";
import {
  archiveProduct as archiveProductRow,
  findCount,
  findProduct,
  findProductBySku,
  insertCount,
  insertProduct,
  listCounts,
  listLastCosts,
  listProducts,
  listReceipts,
  lockCount,
  setCountStatus,
  stockEventExists,
  updateProduct as updateProductRow,
  type ProductWrite,
} from "./products.provider";
import type { LastCost, ProductAdminDto, ReceiptSummary, StockCountDto } from "./products.types";
import type {
  CreateProductPayload,
  ReceiveStockPayload,
  StockAdjustmentPayload,
  StockCountPayload,
  UpdateProductPayload,
} from "./stock.schemas";

// The owner's stock work (SPEC rules 6 to 8). Every function asserts ADMIN
// first; actor and "today" come from the session and the clock. Every
// mutation writes its audit row in the same transaction (rule 14).

// ——— products ———

export async function getProducts(): Promise<ProductAdminDto[]> {
  await verifyAdmin();
  return listProducts(autocommit());
}

export async function getProduct(id: string): Promise<ProductAdminDto | null> {
  await verifyAdmin();
  return findProduct(autocommit(), id);
}

function toWrite(input: CreateProductPayload): ProductWrite {
  // SPEC rule 6: no fake prices. A product cannot be on sale without one.
  if (input.active && input.price === null) {
    throw new DomainError("VALIDATION", "Set a price before putting the product on sale.");
  }
  return {
    sku: input.sku,
    name: input.name,
    size: input.size,
    category: input.category,
    priceCents: input.price,
    lowStockThreshold: input.lowStockThreshold,
    active: input.active,
  };
}

const SKU_TAKEN = "Another product already uses that stock code.";

export async function createProduct(input: CreateProductPayload): Promise<ProductAdminDto> {
  const admin = await verifyAdmin();
  const data = toWrite(input);
  try {
    return await withSerializableTx(async (tx) => {
      if (await findProductBySku(tx, data.sku)) throw new DomainError("VALIDATION", SKU_TAKEN);
      const product = await insertProduct(tx, data);
      await insertAuditEvent(tx, {
        actorId: admin.userId,
        entity: "product",
        entityId: product.id,
        action: "PRODUCT_CREATED",
        metadata: { sku: product.sku, priceCents: product.priceCents, active: product.active },
      });
      return product;
    });
  } catch (error) {
    if (isUniqueViolation(error, "sku")) throw new DomainError("VALIDATION", SKU_TAKEN);
    throw error;
  }
}

/** A price change makes every open quote stale, so no customer pays a price they did not see (SPEC rule 2). */
export async function updateProduct(input: UpdateProductPayload): Promise<ProductAdminDto> {
  const admin = await verifyAdmin();
  const { id, ...fields } = input;
  const data = toWrite(fields);
  try {
    return await withSerializableTx(async (tx) => {
      const current = await findProduct(tx, id);
      if (!current) throw new DomainError("NOT_FOUND", "That product does not exist.");
      if (current.archived) throw new DomainError("VALIDATION", "An archived product cannot be changed.");
      const clash = await findProductBySku(tx, data.sku);
      if (clash && clash.id !== id) throw new DomainError("VALIDATION", SKU_TAKEN);
      const product = await updateProductRow(tx, id, data);
      if (current.priceCents !== product.priceCents) {
        await insertAuditEvent(tx, {
          actorId: admin.userId,
          entity: "product",
          entityId: id,
          action: "PRICE_CHANGED",
          metadata: { fromCents: current.priceCents, toCents: product.priceCents },
        });
      }
      await insertAuditEvent(tx, {
        actorId: admin.userId,
        entity: "product",
        entityId: id,
        action: "PRODUCT_UPDATED",
        metadata: { sku: product.sku, active: product.active },
      });
      return product;
    });
  } catch (error) {
    if (isUniqueViolation(error, "sku")) throw new DomainError("VALIDATION", SKU_TAKEN);
    throw error;
  }
}

export async function archiveProduct(id: string): Promise<ProductAdminDto> {
  const admin = await verifyAdmin();
  return withSerializableTx(async (tx) => {
    const current = await findProduct(tx, id);
    if (!current) throw new DomainError("NOT_FOUND", "That product does not exist.");
    if (current.archived) return current;
    // An archived product takes no stock movements, so stock left on it could never leave the books.
    if (current.quantity > 0) {
      throw new DomainError(
        "VALIDATION",
        `${current.name} still has ${current.quantity} in stock. Sell it, or record it as lost or taken, before archiving.`,
      );
    }
    const product = await archiveProductRow(tx, id);
    await insertAuditEvent(tx, { actorId: admin.userId, entity: "product", entityId: id, action: "PRODUCT_ARCHIVED" });
    return product;
  });
}

// ——— receipts ———

export type ReceiveFormData = { products: ProductAdminDto[]; suppliers: SupplierDto[]; lastCosts: LastCost[]; today: IsoDate };

export async function getReceiveFormData(): Promise<ReceiveFormData> {
  await verifyAdmin();
  const tx = autocommit();
  const [products, suppliers, lastCosts] = await Promise.all([listProducts(tx), listSuppliers(tx), listLastCosts(tx)]);
  return { products, suppliers, lastCosts, today: todayInAppTz() };
}

export async function receiveStockReceipt(input: ReceiveStockPayload): Promise<{ receiptId: string; entryId: string }> {
  const admin = await verifyAdmin();
  if (input.receivedOn > todayInAppTz()) throw new DomainError("VALIDATION", "The receipt date cannot be in the future.");
  return withUniqueRetry(
    () =>
      withSerializableTx(async (tx) => {
        const replay = (await findReceiptByKey(tx, input.requestId)) !== null;
        const { receipt, entry } = await receiveStock(tx, {
          idempotencyKey: input.requestId,
          actorId: admin.userId,
          supplierId: input.supplierId,
          invoiceRef: input.invoiceRef,
          receivedOn: input.receivedOn,
          fundsSource: input.fundsSource,
          directCostCents: input.directCost,
          lines: input.lines.map((line) => ({
            productId: line.productId,
            packs: line.packs,
            unitsPerPack: line.unitsPerPack,
            lineCostCents: line.lineCost,
          })),
        });
        if (!replay) {
          await insertAuditEvent(tx, {
            actorId: admin.userId,
            entity: "stock_receipt",
            entityId: receipt.id,
            action: "STOCK_RECEIVED",
            metadata: { totalCents: receipt.totalCents, lineCount: receipt.lines.length, entryId: entry.id },
          });
        }
        return { receiptId: receipt.id, entryId: entry.id };
      }),
    "idempotencyKey",
  );
}

export async function getReceipts(limit: number): Promise<{ receipts: ReceiptSummary[]; total: number }> {
  await verifyAdmin();
  const tx = autocommit();
  const { receipts, total } = await listReceipts(tx, limit);
  const entries = await findEntryIdsBySource(tx, "stock_receipt", receipts.map((receipt) => receipt.id));
  return { total, receipts: receipts.map((receipt) => ({ ...receipt, entryId: entries.get(receipt.id) ?? null })) };
}

// ——— losses and owner withdrawals ———

const ADJUSTMENT = {
  LOSS: { sourceType: "stock_loss", action: "STOCK_LOSS", run: recordLoss },
  OWNER_WITHDRAWAL: { sourceType: "owner_withdrawal", action: "OWNER_WITHDRAWAL", run: recordOwnerWithdrawal },
} as const;

/** Stock that left without a sale: lost (an expense) or taken by the owner (drawings, never an expense). */
export async function recordStockAdjustment(input: StockAdjustmentPayload): Promise<{ entryId: string | null }> {
  const admin = await verifyAdmin();
  const kind = ADJUSTMENT[input.kind];
  return withSerializableTx(async (tx) => {
    // A retried request must not take the stock out twice.
    if (await stockEventExists(tx, kind.sourceType, input.requestId)) {
      const entry = await findEntryByKey(tx, `${kind.sourceType}:${input.requestId}`);
      return { entryId: entry?.id ?? null };
    }
    const { issue, entry } = await kind.run(tx, {
      idempotencyKey: input.requestId,
      productId: input.productId,
      quantity: input.quantity,
      reason: input.reason,
      actorId: admin.userId,
      effectiveDate: todayInAppTz(),
    });
    await insertAuditEvent(tx, {
      actorId: admin.userId,
      entity: "product",
      entityId: input.productId,
      action: kind.action,
      metadata: { quantity: input.quantity, costCents: issue.costCents, entryId: entry?.id ?? null },
    });
    return { entryId: entry?.id ?? null };
  });
}

// ——— stock counts (rule 8) ———

export async function getStockCounts(limit: number): Promise<StockCountDto[]> {
  await verifyAdmin();
  return listCounts(autocommit(), limit);
}

export async function getStockCount(id: string): Promise<StockCountDto | null> {
  await verifyAdmin();
  return findCount(autocommit(), id);
}

/** Save what was counted as a DRAFT. Nothing posts until the count is approved. */
export async function saveStockCount(input: StockCountPayload): Promise<{ countId: string }> {
  const admin = await verifyAdmin();
  const ids = input.lines.map((line) => line.productId);
  if (new Set(ids).size !== ids.length) throw new DomainError("VALIDATION", "A product appears twice in the count.");
  return withSerializableTx(async (tx) => {
    const products = new Map((await listProducts(tx)).map((product) => [product.id, product]));
    const lines = input.lines.map((line) => {
      const product = products.get(line.productId);
      if (!product) throw new DomainError("NOT_FOUND", "One of the products no longer exists. Reload and count again.");
      const reason = line.reason ?? "";
      if (line.counted !== product.quantity && !reason) {
        throw new DomainError("REASON_REQUIRED", `Say why ${product.name} is ${line.counted < product.quantity ? "short" : "over"}.`);
      }
      return { productId: product.id, name: product.name, expected: product.quantity, counted: line.counted, reason };
    });
    const count = await insertCount(tx, { countedOn: todayInAppTz(), actorId: admin.userId, lines });
    return { countId: count.id };
  });
}

/** Post the differences: shortages to stock losses, surpluses to stock adjustment gains. Once. */
export async function approveStockCount(countId: string): Promise<{ shortages: number; surpluses: number }> {
  const admin = await verifyAdmin();
  return withSerializableTx(async (tx) => {
    const locked = await lockCount(tx, countId);
    if (!locked) throw new DomainError("NOT_FOUND", "That count does not exist.");
    if (locked.status === "DISCARDED") throw new DomainError("VALIDATION", "That count was discarded. Count again.");
    const count = (await findCount(tx, countId))!;
    const differences = count.lines.filter((line) => line.counted !== line.expected);
    const tally = {
      shortages: differences.filter((line) => line.counted < line.expected).length,
      surpluses: differences.filter((line) => line.counted > line.expected).length,
    };
    if (locked.status === "APPROVED") return tally;

    const today = todayInAppTz();
    for (const line of differences) {
      // The count compared against stock as it was. If stock has moved since, the difference is no longer true.
      const onHand = (await findPosition(tx, line.productId))?.quantity ?? 0;
      if (onHand !== line.expected) {
        throw new DomainError(
          "VALIDATION",
          `${line.name} had ${line.expected} in stock when you counted and has ${onHand} now. Discard this count and count again.`,
        );
      }
      const event = {
        idempotencyKey: `${count.id}:${line.productId}`,
        productId: line.productId,
        quantity: Math.abs(line.counted - line.expected),
        reason: line.reason,
        actorId: admin.userId,
        effectiveDate: today,
      };
      if (line.counted < line.expected) await applyCountShortage(tx, event);
      else await applyCountSurplus(tx, event);
    }
    await setCountStatus(tx, count.id, "APPROVED", admin.userId);
    await insertAuditEvent(tx, {
      actorId: admin.userId,
      entity: "stock_count",
      entityId: count.id,
      action: "STOCK_COUNT_APPROVED",
      metadata: tally,
    });
    return tally;
  });
}

export async function discardStockCount(countId: string): Promise<void> {
  await verifyAdmin();
  await withSerializableTx(async (tx) => {
    const locked = await lockCount(tx, countId);
    if (!locked) throw new DomainError("NOT_FOUND", "That count does not exist.");
    if (locked.status === "APPROVED") throw new DomainError("VALIDATION", "An approved count cannot be discarded.");
    if (locked.status === "DRAFT") await setCountStatus(tx, countId, "DISCARDED", null);
  });
}
