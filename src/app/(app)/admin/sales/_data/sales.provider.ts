import "server-only";
import { clientOf } from "@/lib/server/db";
import type { Tx } from "@/lib/server/tx";
import { fromIsoDate, toIsoDate, type IsoDate } from "@/lib/shared/dates";
import type { CatalogueProduct, ReturnDto, SaleDto } from "./sales.types";

// Sales database access. A sale row is immutable once written; customer
// scoping for reads (own receipts/history) is by customerAccountId, which the
// public service resolves from the session (SPEC Exception E1).

const saleSelect = {
  id: true,
  customerAccountId: true,
  channel: true,
  actorId: true,
  totalCents: true,
  costCents: true,
  prepaidAppliedCents: true,
  receivableCents: true,
  paidDirectCents: true,
  paidDirectMethod: true,
  idempotencyKey: true,
  requestHash: true,
  effectiveDate: true,
  postedAt: true,
  lines: {
    select: {
      id: true,
      productId: true,
      nameSnapshot: true,
      quantity: true,
      unitPriceCents: true,
      lineTotalCents: true,
      costCents: true,
    },
    orderBy: { nameSnapshot: "asc" as const },
  },
} as const;

type SaleRow = Omit<SaleDto, "effectiveDate"> & { effectiveDate: Date };

function toSaleDto(row: SaleRow): SaleDto {
  return { ...row, effectiveDate: toIsoDate(row.effectiveDate) };
}

export async function findSaleByKey(tx: Tx, idempotencyKey: string): Promise<SaleDto | null> {
  const row = await clientOf(tx).sale.findUnique({ where: { idempotencyKey }, select: saleSelect });
  return row ? toSaleDto(row) : null;
}

export async function findSaleById(tx: Tx, id: string): Promise<SaleDto | null> {
  const row = await clientOf(tx).sale.findUnique({ where: { id }, select: saleSelect });
  return row ? toSaleDto(row) : null;
}

/** Own-records read (E1): the sale must belong to this customer. */
export async function findCustomerSale(tx: Tx, customerAccountId: string, id: string): Promise<SaleDto | null> {
  const row = await clientOf(tx).sale.findFirst({ where: { id, customerAccountId }, select: saleSelect });
  return row ? toSaleDto(row) : null;
}

/** Row lock on the (immutable) sale: serialises returns against the same sale. */
export async function lockSale(tx: Tx, id: string): Promise<{ id: string } | null> {
  const rows = await clientOf(tx).$queryRaw<{ id: string }[]>`SELECT "id" FROM "sale" WHERE "id" = ${id} FOR UPDATE`;
  return rows[0] ?? null;
}

export type InsertSaleData = Omit<SaleDto, "id" | "postedAt" | "lines"> & {
  lines: Omit<SaleDto["lines"][number], "id">[];
};

export async function insertSale(tx: Tx, data: InsertSaleData): Promise<SaleDto> {
  const row = await clientOf(tx).sale.create({
    data: {
      customerAccountId: data.customerAccountId,
      channel: data.channel,
      actorId: data.actorId,
      totalCents: data.totalCents,
      costCents: data.costCents,
      prepaidAppliedCents: data.prepaidAppliedCents,
      receivableCents: data.receivableCents,
      paidDirectCents: data.paidDirectCents,
      paidDirectMethod: data.paidDirectMethod,
      idempotencyKey: data.idempotencyKey,
      requestHash: data.requestHash,
      effectiveDate: fromIsoDate(data.effectiveDate),
      lines: { create: data.lines },
    },
    select: saleSelect,
  });
  return toSaleDto(row);
}

/** Sellable products with their stock on hand — the storefront and checkout both read this. */
export async function listCatalogue(tx: Tx): Promise<CatalogueProduct[]> {
  const rows = await clientOf(tx).product.findMany({
    where: { active: true, archivedAt: null, priceCents: { not: null } },
    select: {
      id: true,
      sku: true,
      name: true,
      size: true,
      category: true,
      priceCents: true,
      lowStockThreshold: true,
      position: { select: { quantity: true } },
    },
    orderBy: [{ category: "asc" }, { name: "asc" }],
  });
  return rows.map((row) => ({
    id: row.id,
    sku: row.sku,
    name: row.name,
    size: row.size,
    category: row.category,
    priceCents: row.priceCents!,
    lowStockThreshold: row.lowStockThreshold,
    stockQuantity: row.position?.quantity ?? 0,
  }));
}

// ——— returns ———

const returnSelect = {
  id: true,
  saleId: true,
  reason: true,
  refundTo: true,
  actorId: true,
  idempotencyKey: true,
  lines: {
    select: { id: true, saleLineId: true, quantity: true, amountCents: true, costCents: true, restocked: true },
    orderBy: { id: "asc" as const },
  },
} as const;

type ReturnRow = Omit<ReturnDto, "amountCents" | "refundTo"> & { refundTo: string };

function toReturnDto(row: ReturnRow): ReturnDto {
  return {
    ...row,
    refundTo: row.refundTo as ReturnDto["refundTo"],
    amountCents: row.lines.reduce((sum, line) => sum + line.amountCents, 0),
  };
}

export async function findReturnByKey(tx: Tx, idempotencyKey: string): Promise<ReturnDto | null> {
  const row = await clientOf(tx).saleReturn.findUnique({ where: { idempotencyKey }, select: returnSelect });
  return row ? toReturnDto(row) : null;
}

/** Cumulative quantity and cost already returned per sale line (A15 bound). */
export async function sumReturnedBySaleLine(
  tx: Tx,
  saleId: string,
): Promise<Map<string, { quantity: number; costCents: number; amountCents: number }>> {
  const groups = await clientOf(tx).saleReturnLine.groupBy({
    by: ["saleLineId"],
    where: { ret: { saleId } },
    _sum: { quantity: true, costCents: true, amountCents: true },
  });
  return new Map(
    groups.map((group) => [
      group.saleLineId,
      { quantity: group._sum.quantity ?? 0, costCents: group._sum.costCents ?? 0, amountCents: group._sum.amountCents ?? 0 },
    ]),
  );
}

export type InsertReturnData = {
  saleId: string;
  reason: string;
  refundTo: string;
  actorId: string;
  idempotencyKey: string;
  lines: { saleLineId: string; quantity: number; amountCents: number; costCents: number; restocked: boolean }[];
};

export async function insertReturn(tx: Tx, data: InsertReturnData): Promise<ReturnDto> {
  const row = await clientOf(tx).saleReturn.create({
    data: { ...data, lines: { create: data.lines } },
    select: returnSelect,
  });
  return toReturnDto(row);
}

/** Sales for a customer in a date range (history), newest first, capped. */
export async function listCustomerSales(
  tx: Tx,
  customerAccountId: string,
  range: { from: IsoDate; to: IsoDate },
  limit: number,
): Promise<SaleDto[]> {
  const rows = await clientOf(tx).sale.findMany({
    where: { customerAccountId, effectiveDate: { gte: fromIsoDate(range.from), lte: fromIsoDate(range.to) } },
    select: saleSelect,
    orderBy: { postedAt: "desc" },
    take: limit,
  });
  return rows.map(toSaleDto);
}

// ——— admin lists ———

export type SaleListRow = {
  id: string;
  effectiveDate: IsoDate;
  postedAt: Date;
  customerName: string | null;
  channel: SaleDto["channel"];
  totalCents: number;
  paidDirectMethod: SaleDto["paidDirectMethod"];
};

/** Every sale, newest first, capped (admin only). */
export async function listSales(tx: Tx, limit: number): Promise<{ sales: SaleListRow[]; total: number }> {
  const client = clientOf(tx);
  const [rows, total] = await Promise.all([
    client.sale.findMany({
      select: {
        id: true,
        effectiveDate: true,
        postedAt: true,
        channel: true,
        totalCents: true,
        paidDirectMethod: true,
        customerAccount: { select: { displayName: true } },
      },
      orderBy: { postedAt: "desc" },
      take: limit,
    }),
    client.sale.count(),
  ]);
  return {
    total,
    sales: rows.map((row) => ({
      id: row.id,
      effectiveDate: toIsoDate(row.effectiveDate),
      postedAt: row.postedAt,
      customerName: row.customerAccount?.displayName ?? null,
      channel: row.channel,
      totalCents: row.totalCents,
      paidDirectMethod: row.paidDirectMethod,
    })),
  };
}

export async function listReturnsForSale(tx: Tx, saleId: string): Promise<ReturnDto[]> {
  const rows = await clientOf(tx).saleReturn.findMany({ where: { saleId }, select: returnSelect, orderBy: { createdAt: "asc" } });
  return rows.map(toReturnDto);
}
