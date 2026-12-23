import "server-only";
import { z } from "zod";
import { clientOf } from "@/lib/server/db";
import type { Tx } from "@/lib/server/tx";
import { fromIsoDate, toIsoDate, type IsoDate } from "@/lib/shared/dates";
import type { CountLine, CountStatus, LastCost, ProductAdminDto, ReceiptSummary, StockCountDto } from "./products.types";

// The owner's view of the catalogue, receipts and stock counts. Shop-wide
// (SPEC Exception E1): every service that reaches this asserts ADMIN.

const productSelect = {
  id: true,
  sku: true,
  name: true,
  size: true,
  category: true,
  priceCents: true,
  lowStockThreshold: true,
  active: true,
  archivedAt: true,
  position: { select: { quantity: true, valueCents: true } },
} as const;

type ProductRecord = {
  id: string;
  sku: string;
  name: string;
  size: string;
  category: string;
  priceCents: number | null;
  lowStockThreshold: number;
  active: boolean;
  archivedAt: Date | null;
  position: { quantity: number; valueCents: number } | null;
};

function toProduct(row: ProductRecord): ProductAdminDto {
  return {
    id: row.id,
    sku: row.sku,
    name: row.name,
    size: row.size,
    category: row.category,
    priceCents: row.priceCents,
    lowStockThreshold: row.lowStockThreshold,
    active: row.active,
    archived: row.archivedAt !== null,
    quantity: row.position?.quantity ?? 0,
    valueCents: row.position?.valueCents ?? 0,
  };
}

/** Every product that is not archived. The catalogue is small (one fridge), so the cap is a guard, not a page. */
export async function listProducts(tx: Tx, limit = 500): Promise<ProductAdminDto[]> {
  const rows = await clientOf(tx).product.findMany({
    where: { archivedAt: null },
    select: productSelect,
    orderBy: [{ category: "asc" }, { name: "asc" }],
    take: limit,
  });
  return rows.map(toProduct);
}

export async function findProduct(tx: Tx, id: string): Promise<ProductAdminDto | null> {
  const row = await clientOf(tx).product.findUnique({ where: { id }, select: productSelect });
  return row ? toProduct(row) : null;
}

export async function findProductBySku(tx: Tx, sku: string): Promise<ProductAdminDto | null> {
  const row = await clientOf(tx).product.findUnique({ where: { sku }, select: productSelect });
  return row ? toProduct(row) : null;
}

export type ProductWrite = {
  sku: string;
  name: string;
  size: string;
  category: string;
  priceCents: number | null;
  lowStockThreshold: number;
  active: boolean;
};

export async function insertProduct(tx: Tx, data: ProductWrite): Promise<ProductAdminDto> {
  const row = await clientOf(tx).product.create({
    data: {
      sku: data.sku,
      name: data.name,
      size: data.size,
      category: data.category,
      priceCents: data.priceCents,
      lowStockThreshold: data.lowStockThreshold,
      active: data.active,
    },
    select: productSelect,
  });
  return toProduct(row);
}

export async function updateProduct(tx: Tx, id: string, data: ProductWrite): Promise<ProductAdminDto> {
  const row = await clientOf(tx).product.update({
    where: { id },
    data: {
      sku: data.sku,
      name: data.name,
      size: data.size,
      category: data.category,
      priceCents: data.priceCents,
      lowStockThreshold: data.lowStockThreshold,
      active: data.active,
    },
    select: productSelect,
  });
  return toProduct(row);
}

/** Archive, never delete (SPEC rule 6): the product leaves the shop and stays in history. */
export async function archiveProduct(tx: Tx, id: string): Promise<ProductAdminDto> {
  const row = await clientOf(tx).product.update({
    where: { id },
    data: { archivedAt: new Date(), active: false },
    select: productSelect,
  });
  return toProduct(row);
}

// ——— receipts ———

/** The latest receipt line per product, for the unit-cost comparison in the receipt form (SPEC rule 7). */
export async function listLastCosts(tx: Tx): Promise<LastCost[]> {
  const rows = await clientOf(tx).stockReceiptLine.findMany({
    distinct: ["productId"],
    orderBy: [{ productId: "asc" }, { receipt: { receivedOn: "desc" } }, { id: "desc" }],
    select: {
      productId: true,
      unitsPerPack: true,
      quantity: true,
      lineCostCents: true,
      allocatedCostCents: true,
      receipt: { select: { receivedOn: true, supplier: { select: { name: true } } } },
    },
    take: 500,
  });
  const perUnit = (cents: number, quantity: number) => Math.floor((2 * cents + quantity) / (2 * quantity));
  return rows.map((row) => ({
    productId: row.productId,
    supplierName: row.receipt.supplier.name,
    receivedOn: toIsoDate(row.receipt.receivedOn),
    unitsPerPack: row.unitsPerPack,
    unitCostCents: perUnit(row.lineCostCents, row.quantity),
    landedUnitCostCents: perUnit(row.lineCostCents + row.allocatedCostCents, row.quantity),
  }));
}

export async function listReceipts(tx: Tx, limit: number): Promise<{ receipts: Omit<ReceiptSummary, "entryId">[]; total: number }> {
  const client = clientOf(tx);
  const [rows, total] = await Promise.all([
    client.stockReceipt.findMany({
      select: {
        id: true,
        invoiceRef: true,
        receivedOn: true,
        totalCents: true,
        supplier: { select: { name: true } },
        _count: { select: { lines: true } },
      },
      orderBy: [{ receivedOn: "desc" }, { id: "desc" }],
      take: limit,
    }),
    client.stockReceipt.count(),
  ]);
  return {
    total,
    receipts: rows.map((row) => ({
      id: row.id,
      supplierName: row.supplier.name,
      invoiceRef: row.invoiceRef,
      receivedOn: toIsoDate(row.receivedOn),
      totalCents: row.totalCents,
      lineCount: row._count.lines,
    })),
  };
}

/** Has this stock event already been applied? The replay guard for losses, withdrawals and count lines. */
export async function stockEventExists(tx: Tx, sourceType: string, sourceId: string): Promise<boolean> {
  return (await clientOf(tx).stockMovement.count({ where: { sourceType, sourceId } })) > 0;
}

// ——— stock counts ———

// `lines` is a JSON column (SPEC schema): validated on the way out as well as in.
const countLinesSchema = z.array(
  z.object({
    productId: z.string(),
    name: z.string(),
    expected: z.number().int().min(0),
    counted: z.number().int().min(0),
    reason: z.string(),
  }),
);

const countSelect = { id: true, countedOn: true, status: true, lines: true } as const;

function toCount(row: { id: string; countedOn: Date; status: string; lines: unknown }): StockCountDto {
  return {
    id: row.id,
    countedOn: toIsoDate(row.countedOn),
    status: row.status as CountStatus,
    lines: countLinesSchema.parse(row.lines),
  };
}

export async function insertCount(tx: Tx, data: { countedOn: IsoDate; actorId: string; lines: CountLine[] }): Promise<StockCountDto> {
  const row = await clientOf(tx).stockCount.create({
    data: { countedOn: fromIsoDate(data.countedOn), actorId: data.actorId, status: "DRAFT", lines: data.lines },
    select: countSelect,
  });
  return toCount(row);
}

export async function findCount(tx: Tx, id: string): Promise<StockCountDto | null> {
  const row = await clientOf(tx).stockCount.findUnique({ where: { id }, select: countSelect });
  return row ? toCount(row) : null;
}

/** Row lock so a count is approved or discarded exactly once. */
export async function lockCount(tx: Tx, id: string): Promise<{ id: string; status: string } | null> {
  const rows = await clientOf(tx).$queryRaw<{ id: string; status: string }[]>`
    SELECT "id", "status" FROM "stock_count" WHERE "id" = ${id} FOR UPDATE
  `;
  return rows[0] ?? null;
}

export async function setCountStatus(tx: Tx, id: string, status: CountStatus, approvedById: string | null): Promise<void> {
  await clientOf(tx).stockCount.update({ where: { id }, data: { status, approvedById }, select: { id: true } });
}

export async function listCounts(tx: Tx, limit: number): Promise<StockCountDto[]> {
  const rows = await clientOf(tx).stockCount.findMany({
    where: { status: { not: "DISCARDED" } },
    select: countSelect,
    orderBy: [{ countedOn: "desc" }, { id: "desc" }],
    take: limit,
  });
  return rows.map(toCount);
}
