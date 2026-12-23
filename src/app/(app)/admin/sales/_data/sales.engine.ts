import "server-only";
import { createHash } from "node:crypto";
import { DomainError } from "@/lib/server/domain-error";
import { isIdempotencyKey, requestHash } from "@/lib/server/request-hash";
import { withSerializableTx, withUniqueRetry, type Tx } from "@/lib/server/tx";
import { ISO_DATE_PATTERN } from "@/lib/shared/dates";
import { isCents } from "@/lib/shared/money";
import { findPostedEntry, postEntry } from "@/app/(app)/admin/accounting/_data/ledger.engine";
import type { PostedEntry } from "@/app/(app)/admin/accounting/_data/ledger.types";
import { FUNDS_CODE_BY_METHOD, saleLines } from "@/app/(app)/admin/accounting/_data/postings";
import { allocateSale, lockCustomerPosition } from "@/app/(app)/admin/accounting/_data/subledger.engine";
import { touchCustomer } from "@/app/(app)/admin/accounting/_data/subledger.provider";
import { issueStock } from "@/app/(app)/admin/stock/_data/inventory.engine";
import { findSaleByKey, insertSale, listCatalogue } from "./sales.provider";
import type { CartItem, CatalogueProduct, RecordSaleInput, SaleDto } from "./sales.types";

// The sale flow (SPEC rules 1–3): the server decides everything financial.
// One Serializable transaction (retried on serialization failure): lock the
// customer, then stock positions in productId order; re-read prices and
// stock; reject a stale quote; check stock and buying power; write Sale,
// lines, movements, positions and the journal entry; commit.

export const MAX_SALE_LINES = 50;
export const MAX_LINE_QUANTITY = 999;

/** The catalogue version a quote is made under: any price change anywhere changes it. */
export function catalogueVersion(products: Pick<CatalogueProduct, "id" | "priceCents">[]): string {
  const canonical = products
    .map((product) => `${product.id}:${product.priceCents}`)
    .sort()
    .join("|");
  return createHash("sha256").update(canonical).digest("hex").slice(0, 16);
}

/** Pure: merge duplicate products, validate quantities and the line cap (A20). */
export function normaliseItems(items: CartItem[]): CartItem[] {
  if (items.length === 0) throw new DomainError("VALIDATION", "Your cart is empty.");
  const merged = new Map<string, number>();
  for (const item of items) {
    if (typeof item.productId !== "string" || !item.productId) {
      throw new DomainError("VALIDATION", "Each line needs a product.");
    }
    if (!isCents(item.quantity) || item.quantity < 1 || item.quantity > MAX_LINE_QUANTITY) {
      throw new DomainError("VALIDATION", `Quantities must be whole numbers from 1 to ${MAX_LINE_QUANTITY}.`);
    }
    merged.set(item.productId, (merged.get(item.productId) ?? 0) + item.quantity);
  }
  if (merged.size > MAX_SALE_LINES) throw new DomainError("VALIDATION", `A sale can have at most ${MAX_SALE_LINES} lines.`);
  return [...merged.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([productId, quantity]) => ({ productId, quantity }));
}

function salePayload(input: RecordSaleInput, items: CartItem[]) {
  return {
    channel: input.channel,
    customerAccountId: input.customerAccountId,
    items,
    quoteVersion: input.quoteVersion,
    paidDirectMethod: input.paidDirectMethod,
    effectiveDate: input.effectiveDate,
  };
}

export type SaleResult = { sale: SaleDto; entry: PostedEntry; replayed: boolean };

/** Test seam: a hook run after stock has been written, before the sale row. */
export type SaleHooks = { afterStockWrite?: () => Promise<void> };

export async function recordSale(input: RecordSaleInput, hooks: SaleHooks = {}): Promise<SaleResult> {
  if (!isIdempotencyKey(input.idempotencyKey)) throw new DomainError("VALIDATION", "Missing request id; reload and try again.");
  if (!ISO_DATE_PATTERN.test(input.effectiveDate)) throw new DomainError("VALIDATION", "Invalid date.");
  if (!input.customerAccountId && !input.paidDirectMethod) {
    throw new DomainError("VALIDATION", "A sale without a customer must be paid now.");
  }
  const items = normaliseItems(input.items);
  const hash = requestHash(salePayload(input, items));

  return withUniqueRetry(() => withSerializableTx(async (tx) => {
    const existing = await findSaleByKey(tx, input.idempotencyKey);
    if (existing) {
      if (existing.actorId !== input.actorId || existing.requestHash !== hash) {
        throw new DomainError("IDEMPOTENCY_CONFLICT", "This request id was already used for a different purchase.");
      }
      const entry = await findPostedEntry(tx, `sale:${existing.id}`);
      return { sale: existing, entry, replayed: true };
    }

    // 1. Lock the customer first (SPEC rule 2 lock order), then positions.
    const position = input.customerAccountId ? await lockCustomerPosition(tx, input.customerAccountId) : null;
    if (position && position.status !== "ACTIVE") {
      throw new DomainError("FORBIDDEN", "This account is disabled. Ask the shop owner.");
    }

    // 2. Re-read prices; a changed catalogue means the quote is stale.
    const catalogue = await listCatalogue(tx);
    if (catalogueVersion(catalogue) !== input.quoteVersion) {
      throw new DomainError("STALE_QUOTE", "Prices have changed since you loaded the shop. Check your cart and confirm again.");
    }
    const byId = new Map(catalogue.map((product) => [product.id, product]));
    const priced = items.map((item) => {
      const product = byId.get(item.productId);
      if (!product) throw new DomainError("VALIDATION", "One of the items is no longer on sale.");
      return { ...item, product, lineTotalCents: item.quantity * product.priceCents };
    });
    const totalCents = priced.reduce((sum, line) => sum + line.lineTotalCents, 0);

    // 3. Funding: paid now in full, or prepaid first then the tab within the limit.
    let prepaidAppliedCents = 0;
    let receivableCents = 0;
    let paidDirectCents = 0;
    if (input.paidDirectMethod) {
      paidDirectCents = totalCents;
    } else {
      const allocation = allocateSale(position!, totalCents);
      if (!allocation.ok) throw new DomainError("INSUFFICIENT_FUNDS", allocation.message);
      prepaidAppliedCents = allocation.prepaidAppliedCents;
      receivableCents = allocation.receivableCents;
    }

    // 4. Stock: locks positions in productId order, rejects if any is short.
    const issues = await issueStock(tx, {
      items,
      type: "SALE",
      sourceType: "sale",
      sourceId: input.idempotencyKey,
      actorId: input.actorId,
      effectiveDate: input.effectiveDate,
      reason: null,
    });
    const costByProduct = new Map(issues.map((issue) => [issue.productId, issue.costCents]));
    if (hooks.afterStockWrite) await hooks.afterStockWrite();

    // 5. The documents and the journal.
    const sale = await insertSale(tx, {
      customerAccountId: input.customerAccountId,
      channel: input.channel,
      actorId: input.actorId,
      totalCents,
      costCents: issues.reduce((sum, issue) => sum + issue.costCents, 0),
      prepaidAppliedCents,
      receivableCents,
      paidDirectCents,
      paidDirectMethod: input.paidDirectMethod,
      idempotencyKey: input.idempotencyKey,
      requestHash: hash,
      effectiveDate: input.effectiveDate,
      lines: priced.map((line) => ({
        productId: line.productId,
        nameSnapshot: `${line.product.name} ${line.product.size}`.trim(),
        quantity: line.quantity,
        unitPriceCents: line.product.priceCents,
        lineTotalCents: line.lineTotalCents,
        costCents: costByProduct.get(line.productId)!,
      })),
    });
    if (input.customerAccountId && !input.paidDirectMethod) await touchCustomer(tx, input.customerAccountId);
    const entry = await postEntry(tx, saleEntryInput(sale));
    return { sale, entry, replayed: false };
  }), "idempotencyKey");
}

function saleEntryInput(sale: SaleDto) {
  return {
    eventType: "SALE" as const,
    sourceType: "sale",
    sourceId: sale.id,
    idempotencyKey: `sale:${sale.id}`,
    effectiveDate: sale.effectiveDate,
    actorId: sale.actorId,
    description: sale.customerAccountId
      ? `Sale: ${sale.lines.map((line) => `${line.quantity} × ${line.nameSnapshot}`).join(", ")}`
      : `Walk-up sale: ${sale.lines.map((line) => `${line.quantity} × ${line.nameSnapshot}`).join(", ")}`,
    lines: saleLines({
      customerAccountId: sale.customerAccountId,
      totalCents: sale.totalCents,
      costCents: sale.costCents,
      prepaidAppliedCents: sale.prepaidAppliedCents,
      receivableCents: sale.receivableCents,
      paidDirectCents: sale.paidDirectCents,
      paidDirectCode: sale.paidDirectMethod ? FUNDS_CODE_BY_METHOD[sale.paidDirectMethod] : null,
    }),
  };
}

/** The shop's current quote: catalogue + its version, in one read. */
export async function currentQuote(tx: Tx): Promise<{ products: CatalogueProduct[]; quoteVersion: string }> {
  const products = await listCatalogue(tx);
  return { products, quoteVersion: catalogueVersion(products) };
}
