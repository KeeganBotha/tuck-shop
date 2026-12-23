import "server-only";
import { DomainError } from "@/lib/server/domain-error";
import type { Tx } from "@/lib/server/tx";
import { ISO_DATE_PATTERN, type IsoDate } from "@/lib/shared/dates";
import { isCents } from "@/lib/shared/money";
import { postEntry } from "@/app/(app)/admin/accounting/_data/ledger.engine";
import type { PostedEntry } from "@/app/(app)/admin/accounting/_data/ledger.types";
import {
  CREDIT_CODE_BY_FUNDS_SOURCE,
  countSurplusLines,
  ownerWithdrawalLines,
  stockLossLines,
  stockReceiptLines,
} from "@/app/(app)/admin/accounting/_data/postings";
import { allocateProportionally, averageUnitCost, issueCost } from "./costing";
import {
  ensurePositions,
  findProductsByIds,
  findReceiptByInvoice,
  findReceiptByKey,
  findSupplierById,
  insertMovement,
  insertReceipt,
  listPositions,
  lockPosition,
  sumMovementsByProduct,
  updatePosition,
} from "./inventory.provider";
import type {
  IssueItem,
  IssueResult,
  PositionDto,
  ReceiptDto,
  ReceiveStockInput,
  StockMoveType,
} from "./inventory.types";

// The inventory engine (SPEC "Inventory costing", rules 7–8): every stock
// change is a StockMovement plus a StockPosition update under a row lock,
// and the position must always equal Σ movements. Engine contract as the
// ledger engine: `(tx, …)` with actorId, called only from verified services.

function assertDate(date: string): void {
  if (!ISO_DATE_PATTERN.test(date)) throw new DomainError("VALIDATION", `Invalid date "${date}"; expected YYYY-MM-DD.`);
}

function assertQuantity(quantity: number, label = "quantity"): void {
  if (!isCents(quantity) || quantity <= 0) throw new DomainError("VALIDATION", `${label} must be a whole number above zero.`);
}

/** Lock positions in productId order (SPEC rule 2) so concurrent sales never deadlock. */
async function lockPositionsInOrder(tx: Tx, productIds: string[]): Promise<Map<string, PositionDto>> {
  const ordered = [...new Set(productIds)].sort();
  await ensurePositions(tx, ordered);
  const positions = new Map<string, PositionDto>();
  for (const productId of ordered) {
    const position = await lockPosition(tx, productId);
    if (!position) throw new Error(`stock position missing for ${productId}`);
    positions.set(productId, position);
  }
  return positions;
}

async function requireProducts(tx: Tx, productIds: string[], forReceipt: boolean) {
  const ids = [...new Set(productIds)];
  const products = await findProductsByIds(tx, ids);
  const byId = new Map(products.map((product) => [product.id, product]));
  for (const id of ids) {
    const product = byId.get(id);
    if (!product) throw new DomainError("NOT_FOUND", "That product does not exist.");
    if (product.archivedAt) throw new DomainError("VALIDATION", `${product.name} is archived.`);
    if (!forReceipt && !product.active) throw new DomainError("VALIDATION", `${product.name} is not on sale.`);
  }
  return byId;
}

// ——— receipts ———

/**
 * Rule 7: supplier, invoice, date, funds source, lines (packs × units/pack,
 * line cost) and direct costs → unit quantities, landed cost (direct cost
 * allocated by largest remainder in proportion to line cost), movements,
 * position updates and the journal, all in ONE transaction. Idempotent by key.
 */
export async function receiveStock(tx: Tx, input: ReceiveStockInput): Promise<{ receipt: ReceiptDto; entry: PostedEntry }> {
  assertDate(input.receivedOn);
  if (!input.invoiceRef.trim()) throw new DomainError("VALIDATION", "Enter the supplier's invoice reference.");
  if (input.lines.length === 0) throw new DomainError("VALIDATION", "A receipt needs at least one line.");
  if (!isCents(input.directCostCents) || input.directCostCents < 0) {
    throw new DomainError("VALIDATION", "Direct costs must be zero or more.");
  }
  const seen = new Set<string>();
  for (const line of input.lines) {
    assertQuantity(line.packs, "Packs");
    assertQuantity(line.unitsPerPack, "Units per pack");
    if (!isCents(line.lineCostCents) || line.lineCostCents < 0) {
      throw new DomainError("VALIDATION", "A line cost must be zero or more.");
    }
    if (seen.has(line.productId)) throw new DomainError("VALIDATION", "A product appears on two lines; combine them.");
    seen.add(line.productId);
  }
  const lineCostTotal = input.lines.reduce((sum, line) => sum + line.lineCostCents, 0);
  const totalCents = lineCostTotal + input.directCostCents;
  if (totalCents <= 0) {
    throw new DomainError("VALIDATION", "A receipt needs a cost. Record free stock as a count surplus.");
  }

  const existing = await findReceiptByKey(tx, input.idempotencyKey);
  if (existing) {
    const entry = await postEntry(tx, receiptEntryInput(existing, input.actorId));
    return { receipt: existing, entry };
  }
  if (!(await findSupplierById(tx, input.supplierId))) throw new DomainError("NOT_FOUND", "That supplier does not exist.");
  if (await findReceiptByInvoice(tx, input.supplierId, input.invoiceRef)) {
    throw new DomainError("VALIDATION", `Invoice ${input.invoiceRef} from this supplier is already recorded.`);
  }
  await requireProducts(tx, input.lines.map((line) => line.productId), true);

  const allocated = allocateProportionally(input.directCostCents, input.lines.map((line) => line.lineCostCents));
  const positions = await lockPositionsInOrder(tx, input.lines.map((line) => line.productId));

  const receipt = await insertReceipt(tx, {
    supplierId: input.supplierId,
    invoiceRef: input.invoiceRef.trim(),
    receivedOn: input.receivedOn,
    fundsSource: input.fundsSource,
    directCostCents: input.directCostCents,
    totalCents,
    actorId: input.actorId,
    idempotencyKey: input.idempotencyKey,
    lines: input.lines.map((line, index) => ({
      lineNo: index + 1,
      productId: line.productId,
      packs: line.packs,
      unitsPerPack: line.unitsPerPack,
      quantity: line.packs * line.unitsPerPack,
      lineCostCents: line.lineCostCents,
      allocatedCostCents: allocated[index]!,
    })),
  });

  for (const line of receipt.lines) {
    const position = positions.get(line.productId)!;
    await insertMovement(tx, {
      productId: line.productId,
      type: "RECEIPT",
      quantityDelta: line.quantity,
      valueDeltaCents: line.landedCostCents,
      sourceType: "stock_receipt",
      sourceId: receipt.id,
      actorId: input.actorId,
      reason: null,
      effectiveDate: input.receivedOn,
    });
    positions.set(
      line.productId,
      await updatePosition(tx, position, {
        quantity: position.quantity + line.quantity,
        valueCents: position.valueCents + line.landedCostCents,
      }),
    );
  }

  const entry = await postEntry(tx, receiptEntryInput(receipt, input.actorId));
  return { receipt, entry };
}

function receiptEntryInput(receipt: ReceiptDto, actorId: string) {
  return {
    eventType: "STOCK_RECEIPT" as const,
    sourceType: "stock_receipt",
    sourceId: receipt.id,
    idempotencyKey: `stock_receipt:${receipt.id}`,
    effectiveDate: receipt.receivedOn,
    actorId,
    description: `Stock received, invoice ${receipt.invoiceRef}`,
    lines: stockReceiptLines({
      landedCents: receipt.totalCents,
      creditCode: CREDIT_CODE_BY_FUNDS_SOURCE[receipt.fundsSource],
    }),
  };
}

// ——— issues ———

export type IssueInput = {
  items: IssueItem[];
  type: Extract<StockMoveType, "SALE" | "LOSS" | "OWNER_WITHDRAWAL" | "COUNT_SHORTAGE">;
  sourceType: string;
  sourceId: string;
  actorId: string;
  effectiveDate: IsoDate;
  reason: string | null;
};

/**
 * Issue units out of stock at moving-average cost, locking positions in
 * productId order. Rejects the whole issue if any product lacks stock
 * (no negative stock, SPEC). Returns the cost captured per product.
 */
export async function issueStock(tx: Tx, input: IssueInput): Promise<IssueResult[]> {
  assertDate(input.effectiveDate);
  if (input.items.length === 0) throw new DomainError("VALIDATION", "Nothing to issue.");
  for (const item of input.items) assertQuantity(item.quantity);
  if (input.type !== "SALE" && !input.reason?.trim()) {
    throw new DomainError("REASON_REQUIRED", "Say why this stock is leaving.");
  }
  const byProduct = new Map<string, number>();
  for (const item of input.items) byProduct.set(item.productId, (byProduct.get(item.productId) ?? 0) + item.quantity);

  const products = await requireProducts(tx, [...byProduct.keys()], input.type !== "SALE");
  const positions = await lockPositionsInOrder(tx, [...byProduct.keys()]);

  for (const [productId, quantity] of byProduct) {
    const position = positions.get(productId)!;
    if (quantity > position.quantity) {
      const product = products.get(productId)!;
      throw new DomainError(
        "INSUFFICIENT_STOCK",
        position.quantity === 0
          ? `${product.name} is out of stock.`
          : `Only ${position.quantity} of ${product.name} left.`,
      );
    }
  }

  const results: IssueResult[] = [];
  for (const [productId, quantity] of byProduct) {
    const position = positions.get(productId)!;
    const costCents = issueCost(position.valueCents, position.quantity, quantity);
    const movement = await insertMovement(tx, {
      productId,
      type: input.type,
      quantityDelta: -quantity,
      valueDeltaCents: -costCents,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      actorId: input.actorId,
      reason: input.reason,
      effectiveDate: input.effectiveDate,
    });
    positions.set(
      productId,
      await updatePosition(tx, position, {
        quantity: position.quantity - quantity,
        valueCents: position.valueCents - costCents,
      }),
    );
    results.push({ productId, quantity, costCents, movementId: movement.id });
  }
  return results;
}

export type StockEventInput = {
  productId: string;
  quantity: number;
  reason: string;
  actorId: string;
  effectiveDate: IsoDate;
  idempotencyKey: string;
};

/** Stock loss: issue at cost, Dr 5100 / Cr 1200. Reason required. No revenue. */
export async function recordLoss(tx: Tx, input: StockEventInput) {
  const [issue] = await issueStock(tx, {
    items: [{ productId: input.productId, quantity: input.quantity }],
    type: "LOSS",
    sourceType: "stock_loss",
    sourceId: input.idempotencyKey,
    actorId: input.actorId,
    effectiveDate: input.effectiveDate,
    reason: input.reason,
  });
  const entry = await postValuedEvent(tx, input, "STOCK_LOSS", "stock_loss", `Stock lost: ${input.reason}`, stockLossLines(issue!.costCents));
  return { issue: issue!, entry };
}

/** Owner takes stock: issue at cost, Dr 3200 drawings / Cr 1200. Never an expense. */
export async function recordOwnerWithdrawal(tx: Tx, input: StockEventInput) {
  const [issue] = await issueStock(tx, {
    items: [{ productId: input.productId, quantity: input.quantity }],
    type: "OWNER_WITHDRAWAL",
    sourceType: "owner_withdrawal",
    sourceId: input.idempotencyKey,
    actorId: input.actorId,
    effectiveDate: input.effectiveDate,
    reason: input.reason,
  });
  const entry = await postValuedEvent(tx, input, "OWNER_WITHDRAWAL", "owner_withdrawal", `Owner took stock: ${input.reason}`, ownerWithdrawalLines(issue!.costCents));
  return { issue: issue!, entry };
}

/** Count shortage (rule 8, admin-approved): issue at cost, Dr 5100 / Cr 1200. */
export async function applyCountShortage(tx: Tx, input: StockEventInput) {
  const [issue] = await issueStock(tx, {
    items: [{ productId: input.productId, quantity: input.quantity }],
    type: "COUNT_SHORTAGE",
    sourceType: "stock_count",
    sourceId: input.idempotencyKey,
    actorId: input.actorId,
    effectiveDate: input.effectiveDate,
    reason: input.reason,
  });
  const entry = await postValuedEvent(tx, input, "COUNT_SHORTAGE", "stock_count", `Count shortage: ${input.reason}`, stockLossLines(issue!.costCents));
  return { issue: issue!, entry };
}

/**
 * Count surplus (rule 8): units appear, valued at the CURRENT average unit
 * cost (Dr 1200 / Cr 4100). An empty position has no cost basis, so the
 * surplus enters at zero value and nothing is posted.
 */
export async function applyCountSurplus(tx: Tx, input: StockEventInput) {
  assertDate(input.effectiveDate);
  assertQuantity(input.quantity);
  if (!input.reason.trim()) throw new DomainError("REASON_REQUIRED", "Say why this stock appeared.");
  await requireProducts(tx, [input.productId], true);
  const positions = await lockPositionsInOrder(tx, [input.productId]);
  const position = positions.get(input.productId)!;
  const valueCents = averageUnitCost(position.valueCents, position.quantity) * input.quantity;

  const movement = await insertMovement(tx, {
    productId: input.productId,
    type: "COUNT_SURPLUS",
    quantityDelta: input.quantity,
    valueDeltaCents: valueCents,
    sourceType: "stock_count",
    sourceId: input.idempotencyKey,
    actorId: input.actorId,
    reason: input.reason,
    effectiveDate: input.effectiveDate,
  });
  await updatePosition(tx, position, {
    quantity: position.quantity + input.quantity,
    valueCents: position.valueCents + valueCents,
  });
  const entry =
    valueCents > 0
      ? await postValuedEvent(tx, input, "COUNT_SURPLUS", "stock_count", `Count surplus: ${input.reason}`, countSurplusLines(valueCents))
      : null;
  return { movementId: movement.id, valueCents, entry };
}

async function postValuedEvent(
  tx: Tx,
  input: StockEventInput,
  eventType: "STOCK_LOSS" | "OWNER_WITHDRAWAL" | "COUNT_SHORTAGE" | "COUNT_SURPLUS",
  sourceType: string,
  description: string,
  lines: ReturnType<typeof stockLossLines>,
): Promise<PostedEntry | null> {
  if (lines[0]!.debitCents === 0) return null; // zero-value stock: nothing to post
  return postEntry(tx, {
    eventType,
    sourceType,
    sourceId: input.idempotencyKey,
    idempotencyKey: `${sourceType}:${input.idempotencyKey}`,
    effectiveDate: input.effectiveDate,
    actorId: input.actorId,
    description,
    reason: input.reason,
    lines,
  });
}

// ——— returns ———

export type RestockInput = {
  productId: string;
  quantity: number;
  /** The ORIGINAL issue cost of these units (pro rata of the sale line), never today's average. */
  costCents: number;
  sourceType: string;
  sourceId: string;
  actorId: string;
  effectiveDate: IsoDate;
};

/** Saleable goods come back: +quantity at original cost. The caller posts the return entry. */
export async function restockReturn(tx: Tx, input: RestockInput): Promise<{ movementId: string }> {
  assertDate(input.effectiveDate);
  assertQuantity(input.quantity);
  if (!isCents(input.costCents) || input.costCents < 0) throw new DomainError("VALIDATION", "Return cost must be zero or more.");
  await requireProducts(tx, [input.productId], true);
  const positions = await lockPositionsInOrder(tx, [input.productId]);
  const position = positions.get(input.productId)!;
  const movement = await insertMovement(tx, {
    productId: input.productId,
    type: "RETURN",
    quantityDelta: input.quantity,
    valueDeltaCents: input.costCents,
    sourceType: input.sourceType,
    sourceId: input.sourceId,
    actorId: input.actorId,
    reason: null,
    effectiveDate: input.effectiveDate,
  });
  await updatePosition(tx, position, {
    quantity: position.quantity + input.quantity,
    valueCents: position.valueCents + input.costCents,
  });
  return { movementId: movement.id };
}

// ——— opening stock (phase 9 wizard; the engine half lives here) ———

export type OpeningStockInput = {
  items: { productId: string; quantity: number; valueCents: number }[];
  sourceId: string;
  actorId: string;
  effectiveDate: IsoDate;
};

/** Opening quantities and values: only for products with no stock history yet. */
export async function recordOpeningStock(tx: Tx, input: OpeningStockInput): Promise<void> {
  assertDate(input.effectiveDate);
  for (const item of input.items) {
    assertQuantity(item.quantity);
    if (!isCents(item.valueCents) || item.valueCents < 0) throw new DomainError("VALIDATION", "Opening stock value must be zero or more.");
  }
  const ids = input.items.map((item) => item.productId);
  if (new Set(ids).size !== ids.length) throw new DomainError("VALIDATION", "A product appears twice in the opening stock.");
  const products = await requireProducts(tx, ids, true);
  const positions = await lockPositionsInOrder(tx, ids);
  for (const item of input.items) {
    const position = positions.get(item.productId)!;
    if (position.version > 0) {
      throw new DomainError("VALIDATION", `${products.get(item.productId)!.name} already has stock history; opening stock must come first.`);
    }
    await insertMovement(tx, {
      productId: item.productId,
      type: "OPENING",
      quantityDelta: item.quantity,
      valueDeltaCents: item.valueCents,
      sourceType: "opening_balance",
      sourceId: input.sourceId,
      actorId: input.actorId,
      reason: null,
      effectiveDate: input.effectiveDate,
    });
    await updatePosition(tx, position, { quantity: item.quantity, valueCents: item.valueCents });
  }
}

// ——— reconciliation ———

export type PositionDiscrepancy = {
  productId: string;
  position: { quantity: number; valueCents: number };
  movements: { quantity: number; valueCents: number };
};

/** Projection vs truth: every position must equal Σ its movements. Reports, never fixes (SPEC "No silent balancing"). */
export async function reconcilePositions(tx: Tx): Promise<PositionDiscrepancy[]> {
  const [positions, sums] = await Promise.all([listPositions(tx), sumMovementsByProduct(tx)]);
  const sumById = new Map(sums.map((sum) => [sum.productId, sum]));
  const discrepancies: PositionDiscrepancy[] = [];
  for (const position of positions) {
    const sum = sumById.get(position.productId) ?? { quantity: 0, valueCents: 0 };
    if (sum.quantity !== position.quantity || sum.valueCents !== position.valueCents) {
      discrepancies.push({
        productId: position.productId,
        position: { quantity: position.quantity, valueCents: position.valueCents },
        movements: { quantity: sum.quantity, valueCents: sum.valueCents },
      });
    }
    sumById.delete(position.productId);
  }
  for (const [productId, sum] of sumById) {
    if (sum.quantity !== 0 || sum.valueCents !== 0) {
      discrepancies.push({ productId, position: { quantity: 0, valueCents: 0 }, movements: sum });
    }
  }
  return discrepancies;
}
