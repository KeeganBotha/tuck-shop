import "server-only";
import { clientOf } from "@/lib/server/db";
import type { Tx } from "@/lib/server/tx";
import { fromIsoDate, toIsoDate, type IsoDate } from "@/lib/shared/dates";
import type { MovementDto, PositionDto, ReceiptDto, StockMoveType } from "./inventory.types";

// Stock database access. Stock is shop-wide (SPEC Exception E1): the public
// services that reach this assert ADMIN, or are the checkout service acting
// for the session's own customer. Row locks follow SPEC rule 2: positions
// are locked one at a time in productId order (Exception E3 raw SQL).

export type ProductRow = {
  id: string;
  sku: string;
  name: string;
  active: boolean;
  priceCents: number | null;
  archivedAt: Date | null;
};

export async function findProductsByIds(tx: Tx, ids: string[]): Promise<ProductRow[]> {
  return clientOf(tx).product.findMany({
    where: { id: { in: ids } },
    select: { id: true, sku: true, name: true, active: true, priceCents: true, archivedAt: true },
  });
}

/** Make sure a position row exists for each product (quantity 0, value 0). */
export async function ensurePositions(tx: Tx, productIds: string[]): Promise<void> {
  if (productIds.length === 0) return;
  await clientOf(tx).stockPosition.createMany({
    data: productIds.map((productId) => ({ productId })),
    skipDuplicates: true,
  });
}

/** Lock ONE position row (`SELECT … FOR UPDATE`); callers iterate in productId order. */
export async function lockPosition(tx: Tx, productId: string): Promise<PositionDto | null> {
  const rows = await clientOf(tx).$queryRaw<PositionDto[]>`
    SELECT "productId", "quantity", "valueCents", "version"
    FROM "stock_position" WHERE "productId" = ${productId} FOR UPDATE
  `;
  return rows[0] ?? null;
}

export async function findPosition(tx: Tx, productId: string): Promise<PositionDto | null> {
  return clientOf(tx).stockPosition.findUnique({
    where: { productId },
    select: { productId: true, quantity: true, valueCents: true, version: true },
  });
}

export async function listPositions(tx: Tx): Promise<PositionDto[]> {
  return clientOf(tx).stockPosition.findMany({
    select: { productId: true, quantity: true, valueCents: true, version: true },
    orderBy: { productId: "asc" },
  });
}

/** Optimistic write under the row lock: the version must still match. */
export async function updatePosition(
  tx: Tx,
  current: PositionDto,
  next: { quantity: number; valueCents: number },
): Promise<PositionDto> {
  const result = await clientOf(tx).stockPosition.updateMany({
    where: { productId: current.productId, version: current.version },
    data: { quantity: next.quantity, valueCents: next.valueCents, version: current.version + 1 },
  });
  if (result.count !== 1) {
    throw new Error(`stock position ${current.productId} changed under us (version ${current.version})`);
  }
  return { ...current, ...next, version: current.version + 1 };
}

export type InsertMovementData = {
  productId: string;
  type: StockMoveType;
  quantityDelta: number;
  valueDeltaCents: number;
  sourceType: string;
  sourceId: string;
  actorId: string;
  reason: string | null;
  effectiveDate: IsoDate;
};

export async function insertMovement(tx: Tx, data: InsertMovementData): Promise<MovementDto> {
  const row = await clientOf(tx).stockMovement.create({
    data: { ...data, effectiveDate: fromIsoDate(data.effectiveDate) },
    select: { id: true, productId: true, type: true, quantityDelta: true, valueDeltaCents: true, effectiveDate: true },
  });
  return { ...row, effectiveDate: toIsoDate(row.effectiveDate) };
}

export type MovementSums = { productId: string; quantity: number; valueCents: number };

/** Σ movements per product — the truth the position projection must match. */
export async function sumMovementsByProduct(tx: Tx): Promise<MovementSums[]> {
  const groups = await clientOf(tx).stockMovement.groupBy({
    by: ["productId"],
    _sum: { quantityDelta: true, valueDeltaCents: true },
  });
  return groups.map((group) => ({
    productId: group.productId,
    quantity: group._sum.quantityDelta ?? 0,
    valueCents: group._sum.valueDeltaCents ?? 0,
  }));
}

export async function listMovements(tx: Tx, productId: string): Promise<MovementDto[]> {
  const rows = await clientOf(tx).stockMovement.findMany({
    where: { productId },
    orderBy: { createdAt: "asc" },
    select: { id: true, productId: true, type: true, quantityDelta: true, valueDeltaCents: true, effectiveDate: true },
  });
  return rows.map((row) => ({ ...row, effectiveDate: toIsoDate(row.effectiveDate) }));
}

// ——— receipts ———

const receiptSelect = {
  id: true,
  supplierId: true,
  invoiceRef: true,
  receivedOn: true,
  fundsSource: true,
  directCostCents: true,
  totalCents: true,
  idempotencyKey: true,
  lines: {
    select: {
      id: true,
      lineNo: true,
      productId: true,
      packs: true,
      unitsPerPack: true,
      quantity: true,
      lineCostCents: true,
      allocatedCostCents: true,
    },
    orderBy: { lineNo: "asc" as const },
  },
} as const;

type ReceiptRow = {
  id: string;
  supplierId: string;
  invoiceRef: string;
  receivedOn: Date;
  fundsSource: ReceiptDto["fundsSource"];
  directCostCents: number;
  totalCents: number;
  idempotencyKey: string;
  lines: Omit<ReceiptDto["lines"][number], "landedCostCents" | "unitCostCents" | "landedUnitCostCents">[];
};

function roundHalfUp(numerator: number, denominator: number): number {
  return Math.floor((2 * numerator + denominator) / (2 * denominator));
}

function toReceiptDto(row: ReceiptRow): ReceiptDto {
  return {
    ...row,
    receivedOn: toIsoDate(row.receivedOn),
    lines: row.lines.map((line) => {
      const landedCostCents = line.lineCostCents + line.allocatedCostCents;
      return {
        ...line,
        landedCostCents,
        unitCostCents: roundHalfUp(line.lineCostCents, line.quantity),
        landedUnitCostCents: roundHalfUp(landedCostCents, line.quantity),
      };
    }),
  };
}

export async function findReceiptByKey(tx: Tx, idempotencyKey: string): Promise<ReceiptDto | null> {
  const row = await clientOf(tx).stockReceipt.findUnique({ where: { idempotencyKey }, select: receiptSelect });
  return row ? toReceiptDto(row) : null;
}

export async function findReceiptByInvoice(tx: Tx, supplierId: string, invoiceRef: string): Promise<ReceiptDto | null> {
  const row = await clientOf(tx).stockReceipt.findUnique({
    where: { supplierId_invoiceRef: { supplierId, invoiceRef } },
    select: receiptSelect,
  });
  return row ? toReceiptDto(row) : null;
}

export async function findSupplierById(tx: Tx, id: string): Promise<{ id: string; name: string } | null> {
  return clientOf(tx).supplier.findUnique({ where: { id }, select: { id: true, name: true } });
}

export type InsertReceiptData = {
  supplierId: string;
  invoiceRef: string;
  receivedOn: IsoDate;
  fundsSource: ReceiptDto["fundsSource"];
  directCostCents: number;
  totalCents: number;
  actorId: string;
  idempotencyKey: string;
  lines: {
    lineNo: number;
    productId: string;
    packs: number;
    unitsPerPack: number;
    quantity: number;
    lineCostCents: number;
    allocatedCostCents: number;
  }[];
};

export async function insertReceipt(tx: Tx, data: InsertReceiptData): Promise<ReceiptDto> {
  const row = await clientOf(tx).stockReceipt.create({
    data: {
      supplierId: data.supplierId,
      invoiceRef: data.invoiceRef,
      receivedOn: fromIsoDate(data.receivedOn),
      fundsSource: data.fundsSource,
      directCostCents: data.directCostCents,
      totalCents: data.totalCents,
      actorId: data.actorId,
      idempotencyKey: data.idempotencyKey,
      lines: { create: data.lines },
    },
    select: receiptSelect,
  });
  return toReceiptDto(row);
}
