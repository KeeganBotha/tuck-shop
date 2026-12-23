import "server-only";
import { todayInAppTz } from "@/lib/server/dates";
import { DomainError } from "@/lib/server/domain-error";
import { verifyAdmin } from "@/lib/server/session";
import { autocommit } from "@/lib/server/tx";
import { findEntryIdsBySource } from "@/app/(app)/admin/accounting/_data/ledger.provider";
import { findCustomerById } from "@/app/(app)/admin/accounting/_data/subledger.provider";
import { listCustomers } from "@/app/(app)/admin/customers/_data/customers.provider";
import { recordReturn } from "./returns.engine";
import { currentQuote, recordSale } from "./sales.engine";
import { findSaleById, listReturnsForSale, listSales, sumReturnedBySaleLine, type SaleListRow } from "./sales.provider";
import type { ManualSalePayload, SaleReturnPayload } from "./sales.schemas";
import type { CatalogueProduct, ReturnDto, SaleDto } from "./sales.types";

// The owner's sales work: a sale recorded on someone's behalf (or for a
// walk-up buyer who pays now), and returns. Admin-only; the engine prices,
// funds and posts (SPEC rules 1 to 3) and audits returns (rule 14).

export type SaleRow = SaleListRow & { entryId: string | null };

export async function getSales(limit: number): Promise<{ sales: SaleRow[]; total: number }> {
  await verifyAdmin();
  const tx = autocommit();
  const { sales, total } = await listSales(tx, limit);
  const entries = await findEntryIdsBySource(tx, "sale", sales.map((sale) => sale.id));
  return { total, sales: sales.map((sale) => ({ ...sale, entryId: entries.get(sale.id) ?? null })) };
}

export type SaleDetail = {
  sale: SaleDto;
  customerName: string | null;
  entryId: string | null;
  /** Units of each line already returned. */
  returnedByLine: Record<string, number>;
  returns: (ReturnDto & { entryId: string | null })[];
};

export async function getSale(id: string): Promise<SaleDetail | null> {
  await verifyAdmin();
  const tx = autocommit();
  const sale = await findSaleById(tx, id);
  if (!sale) return null;
  const [customer, returned, returns, saleEntries] = await Promise.all([
    sale.customerAccountId ? findCustomerById(tx, sale.customerAccountId) : null,
    sumReturnedBySaleLine(tx, sale.id),
    listReturnsForSale(tx, sale.id),
    findEntryIdsBySource(tx, "sale", [sale.id]),
  ]);
  const returnEntries = await findEntryIdsBySource(tx, "sale_return", returns.map((ret) => ret.id));
  return {
    sale,
    customerName: customer?.displayName ?? null,
    entryId: saleEntries.get(sale.id) ?? null,
    returnedByLine: Object.fromEntries([...returned].map(([lineId, sums]) => [lineId, sums.quantity])),
    returns: returns.map((ret) => ({ ...ret, entryId: returnEntries.get(ret.id) ?? null })),
  };
}

export type SaleFormData = {
  customers: { id: string; displayName: string }[];
  products: CatalogueProduct[];
  quoteVersion: string;
};

export async function getSaleFormData(): Promise<SaleFormData> {
  await verifyAdmin();
  const tx = autocommit();
  const [{ customers }, quote] = await Promise.all([listCustomers(tx, 500), currentQuote(tx)]);
  return {
    customers: customers.filter((customer) => customer.status === "ACTIVE").map(({ id, displayName }) => ({ id, displayName })),
    products: quote.products,
    quoteVersion: quote.quoteVersion,
  };
}

export async function recordManualSale(input: ManualSalePayload): Promise<{ saleId: string; entryId: string }> {
  const admin = await verifyAdmin();
  if (input.paidWith === "ACCOUNT" && !input.customerAccountId) {
    throw new DomainError("VALIDATION", "Choose the customer whose account this goes on, or choose how the buyer paid.");
  }
  const { sale, entry } = await recordSale({
    idempotencyKey: input.requestId,
    actorId: admin.userId,
    channel: "ADMIN",
    customerAccountId: input.customerAccountId,
    items: input.items,
    quoteVersion: input.quoteVersion,
    paidDirectMethod: input.paidWith === "ACCOUNT" ? null : input.paidWith,
    effectiveDate: todayInAppTz(),
  });
  return { saleId: sale.id, entryId: entry.id };
}

export async function recordSaleReturn(input: SaleReturnPayload): Promise<{ returnId: string; entryId: string }> {
  const admin = await verifyAdmin();
  const lines = input.lines.filter((line) => line.quantity > 0);
  if (lines.length === 0) throw new DomainError("VALIDATION", "Enter how many of at least one item came back.");
  const { ret, entry } = await recordReturn({
    idempotencyKey: input.requestId,
    actorId: admin.userId,
    saleId: input.saleId,
    lines,
    reason: input.reason,
    refundTo: input.refundTo,
    effectiveDate: todayInAppTz(),
  });
  return { returnId: ret.id, entryId: entry.id };
}
