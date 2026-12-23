// Engine-level fixtures for the accounting tests: thin wrappers that post the
// posting-matrix events through the real engine inside withSerializableTx.
import { withSerializableTx, type Tx } from "@/lib/server/tx";
import { ACCOUNT } from "@/lib/shared/chart-of-accounts";
import type { IsoDate } from "@/lib/shared/dates";
import { postEntry } from "@/app/(app)/admin/accounting/_data/ledger.engine";
import {
  allocatePayment,
  allocateSale,
  customerPosition,
} from "@/app/(app)/admin/accounting/_data/subledger.engine";
import {
  ownerContributionLines,
  paymentLines,
  saleLines,
  stockReceiptLines,
} from "@/app/(app)/admin/accounting/_data/postings";
import { ACTOR, TEST_TODAY } from "./db";

let keyCounter = 0;
export function nextKey(prefix = "k"): string {
  keyCounter += 1;
  return `${prefix}-${keyCounter}`;
}

export async function postCapital(cents: number, date: IsoDate = TEST_TODAY) {
  return withSerializableTx((tx) =>
    postEntry(tx, {
      eventType: "CASH_EVENT",
      sourceType: "cash_event",
      sourceId: nextKey("capital"),
      idempotencyKey: nextKey("capital-key"),
      effectiveDate: date,
      actorId: ACTOR,
      description: "Owner contribution",
      lines: ownerContributionLines(ACCOUNT.CASH_BOX, cents),
    }),
  );
}

export async function postStockPurchase(cents: number, date: IsoDate = TEST_TODAY) {
  return withSerializableTx((tx) =>
    postEntry(tx, {
      eventType: "STOCK_RECEIPT",
      sourceType: "stock_receipt",
      sourceId: nextKey("receipt"),
      idempotencyKey: nextKey("receipt-key"),
      effectiveDate: date,
      actorId: ACTOR,
      description: "Stock bought for cash",
      lines: stockReceiptLines({ landedCents: cents, creditCode: ACCOUNT.CASH_BOX }),
    }),
  );
}

/** A customer sale allocated prepaid-first then tab; throws on rejection. */
export async function postCustomerSale(
  customerAccountId: string,
  totalCents: number,
  costCents: number,
  date: IsoDate = TEST_TODAY,
) {
  return withSerializableTx(async (tx) => {
    const position = await customerPosition(tx, customerAccountId);
    const allocation = allocateSale(position, totalCents);
    if (!allocation.ok) throw new Error(`sale rejected: ${allocation.message}`);
    return postEntry(tx, {
      eventType: "SALE",
      sourceType: "sale",
      sourceId: nextKey("sale"),
      idempotencyKey: nextKey("sale-key"),
      effectiveDate: date,
      actorId: ACTOR,
      description: "Customer sale",
      lines: saleLines({
        customerAccountId,
        totalCents,
        costCents,
        prepaidAppliedCents: allocation.prepaidAppliedCents,
        receivableCents: allocation.receivableCents,
        paidDirectCents: 0,
        paidDirectCode: null,
      }),
    });
  });
}

export async function postVerifiedPayment(
  customerAccountId: string,
  amountCents: number,
  date: IsoDate = TEST_TODAY,
) {
  return withSerializableTx(async (tx) => {
    const position = await customerPosition(tx, customerAccountId);
    const allocation = allocatePayment(position, amountCents);
    return postEntry(tx, {
      eventType: "PAYMENT_VERIFIED",
      sourceType: "payment",
      sourceId: nextKey("payment"),
      idempotencyKey: nextKey("payment-key"),
      effectiveDate: date,
      actorId: ACTOR,
      description: "Cash deposit verified",
      lines: paymentLines({ customerAccountId, fundsCode: ACCOUNT.CASH_BOX, ...allocation }),
    });
  });
}

export async function inTx<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return withSerializableTx(fn);
}
