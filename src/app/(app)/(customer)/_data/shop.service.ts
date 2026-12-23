import "server-only";
import { todayInAppTz } from "@/lib/server/dates";
import { autocommit } from "@/lib/server/tx";
import { verifyCustomer } from "@/app/(app)/_data/access.service";
import { currentQuote, recordSale } from "@/app/(app)/admin/sales/_data/sales.engine";
import { findCustomerSale } from "@/app/(app)/admin/sales/_data/sales.provider";
import type { SaleDto } from "@/app/(app)/admin/sales/_data/sales.types";
import type { PurchasePayload } from "./shop.schemas";
import type { Receipt, Storefront } from "./shop.types";

// The customer's side of the shop. Every function resolves the customer from
// the session first (SPEC E1) and none takes a customer id: the only account
// a purchase or a receipt can touch is the caller's own.

function toReceipt(sale: SaleDto): Receipt {
  return {
    id: sale.id,
    date: sale.effectiveDate,
    postedAt: sale.postedAt,
    totalCents: sale.totalCents,
    fromPrepaidCents: sale.prepaidAppliedCents,
    onTabCents: sale.receivableCents,
    paidNowCents: sale.paidDirectCents,
    lines: sale.lines.map((line) => ({
      name: line.nameSnapshot,
      quantity: line.quantity,
      unitPriceCents: line.unitPriceCents,
      lineTotalCents: line.lineTotalCents,
    })),
  };
}

export async function getStorefront(): Promise<Storefront> {
  await verifyCustomer();
  const { products, quoteVersion } = await currentQuote(autocommit());
  return {
    quoteVersion,
    products: products.map((product) => ({
      id: product.id,
      name: product.name,
      size: product.size,
      category: product.category,
      priceCents: product.priceCents,
      available: product.stockQuantity,
      runningLow: product.stockQuantity > 0 && product.stockQuantity <= product.lowStockThreshold,
    })),
  };
}

/** Record goods taken from the fridge, against the caller's own account. */
export async function recordPurchase(input: PurchasePayload): Promise<Receipt> {
  const customer = await verifyCustomer();
  const { sale } = await recordSale({
    idempotencyKey: input.requestId,
    actorId: customer.userId,
    channel: "SELF_SERVICE",
    customerAccountId: customer.customerAccountId,
    items: input.items,
    quoteVersion: input.quoteVersion,
    paidDirectMethod: null,
    effectiveDate: todayInAppTz(),
  });
  return toReceipt(sale);
}

/** The caller's own receipt, or null: someone else's sale id looks exactly like one that does not exist. */
export async function getReceipt(saleId: string): Promise<Receipt | null> {
  const customer = await verifyCustomer();
  const sale = await findCustomerSale(autocommit(), customer.customerAccountId, saleId);
  return sale ? toReceipt(sale) : null;
}
