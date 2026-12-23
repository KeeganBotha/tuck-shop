import "server-only";
import { DomainError } from "@/lib/server/domain-error";
import type { Tx } from "@/lib/server/tx";
import { ACCOUNT } from "@/lib/shared/chart-of-accounts";
import type { IsoDate } from "@/lib/shared/dates";
import { assertCents } from "@/lib/shared/money";
import { postEntry } from "./ledger.engine";
import type { PostedEntry } from "./ledger.types";
import { findCustomerById, lockCustomer, sumCustomerLines } from "./subledger.provider";

// The customer subledger (SPEC "Customer subledger"). A = receivable (asset,
// 1100), P = prepaid (liability, 2100); both ≥ 0 and at most one > 0 after
// any event. Customer-facing balance = P − A. Buying power = P + max(0,
// limit − A). Balances are derived from journal lines, never stored.

export type CustomerPosition = {
  customerAccountId: string;
  displayName: string;
  status: "ACTIVE" | "DISABLED";
  creditLimitCents: number;
  /** A: what the customer owes. */
  receivableCents: number;
  /** P: prepaid credit held for the customer. */
  prepaidCents: number;
  /** P − A: positive = credit, negative = owes (the customer-facing sign). */
  balanceCents: number;
  /** P + max(0, limit − A). */
  buyingPowerCents: number;
};

function toPosition(
  customer: { id: string; displayName: string; status: "ACTIVE" | "DISABLED"; creditLimitCents: number },
  sums: { receivableCents: number; prepaidCents: number },
): CustomerPosition {
  const { receivableCents, prepaidCents } = sums;
  return {
    customerAccountId: customer.id,
    displayName: customer.displayName,
    status: customer.status,
    creditLimitCents: customer.creditLimitCents,
    receivableCents,
    prepaidCents,
    balanceCents: prepaidCents - receivableCents,
    buyingPowerCents: prepaidCents + Math.max(0, customer.creditLimitCents - receivableCents),
  };
}

export async function customerPosition(tx: Tx, customerAccountId: string): Promise<CustomerPosition> {
  const customer = await findCustomerById(tx, customerAccountId);
  if (!customer) throw new DomainError("NOT_FOUND", "That customer does not exist.");
  return toPosition(customer, await sumCustomerLines(tx, customerAccountId));
}

/** Same as customerPosition, but holds a row lock until the transaction ends (SPEC rule 2). */
export async function lockCustomerPosition(tx: Tx, customerAccountId: string): Promise<CustomerPosition> {
  const customer = await lockCustomer(tx, customerAccountId);
  if (!customer) throw new DomainError("NOT_FOUND", "That customer does not exist.");
  return toPosition(customer, await sumCustomerLines(tx, customerAccountId));
}

export type SaleAllocation =
  | { ok: true; prepaidAppliedCents: number; receivableCents: number }
  | { ok: false; shortfallCents: number; message: string };

/**
 * Pure. Prepaid first (up to P), then the tab (requires A + rest ≤ limit),
 * otherwise the WHOLE sale is rejected with the shortfall (SPEC subledger).
 */
export function allocateSale(
  position: Pick<CustomerPosition, "receivableCents" | "prepaidCents" | "creditLimitCents">,
  totalCents: number,
): SaleAllocation {
  assertCents(totalCents, "totalCents");
  if (totalCents <= 0) throw new DomainError("VALIDATION", "A sale total must be positive.");
  const prepaidAppliedCents = Math.min(position.prepaidCents, totalCents);
  const rest = totalCents - prepaidAppliedCents;
  if (rest === 0) return { ok: true, prepaidAppliedCents, receivableCents: 0 };
  const room = Math.max(0, position.creditLimitCents - position.receivableCents);
  if (rest > room) {
    const shortfallCents = rest - room;
    return {
      ok: false,
      shortfallCents,
      message:
        position.creditLimitCents === 0
          ? "This account is prepaid only. Add funds to cover the purchase."
          : "This purchase would take the tab past its limit. Make a payment first.",
    };
  }
  return { ok: true, prepaidAppliedCents, receivableCents: rest };
}

export type PaymentAllocation = { receivableSettledCents: number; prepaidAddedCents: number };

/** Pure. A verified payment settles A first; the remainder becomes P. */
export function allocatePayment(
  position: Pick<CustomerPosition, "receivableCents">,
  amountCents: number,
): PaymentAllocation {
  assertCents(amountCents, "amountCents");
  if (amountCents <= 0) throw new DomainError("VALIDATION", "A payment must be positive.");
  const receivableSettledCents = Math.min(position.receivableCents, amountCents);
  return { receivableSettledCents, prepaidAddedCents: amountCents - receivableSettledCents };
}

export type NormaliseInput = {
  customerAccountId: string;
  actorId: string;
  effectiveDate: IsoDate;
  /** The reversal/return entry that may have left A and P both non-zero. */
  triggerEntryId: string;
};

/**
 * After a reversal or return, bring (A, P) back to the invariant "both ≥ 0,
 * at most one > 0" with ONE explicit offset entry in the same transaction.
 * Both > 0: Dr 2100 / Cr 1100 for the smaller (SPEC). A < 0 (a reversed sale
 * that had already been paid): the mirror, Dr 1100 / Cr 2100, so the credit
 * shows as prepaid rather than a negative receivable. Returns null when
 * already normal.
 */
export async function normaliseCustomer(tx: Tx, input: NormaliseInput): Promise<PostedEntry | null> {
  const { receivableCents: a, prepaidCents: p } = await sumCustomerLines(tx, input.customerAccountId);
  const net = p - a;
  const targetA = Math.max(0, -net);
  const deltaA = targetA - a; // = targetP − p, so the two lines always balance
  if (deltaA === 0) return null;

  const amount = Math.abs(deltaA);
  const lines =
    deltaA < 0
      ? [
          { code: ACCOUNT.CUSTOMER_PREPAYMENTS, debitCents: amount, customerAccountId: input.customerAccountId },
          { code: ACCOUNT.ACCOUNTS_RECEIVABLE, creditCents: amount, customerAccountId: input.customerAccountId },
        ]
      : [
          { code: ACCOUNT.ACCOUNTS_RECEIVABLE, debitCents: amount, customerAccountId: input.customerAccountId },
          { code: ACCOUNT.CUSTOMER_PREPAYMENTS, creditCents: amount, customerAccountId: input.customerAccountId },
        ];

  return postEntry(tx, {
    eventType: "SUBLEDGER_OFFSET",
    sourceType: "subledger_offset",
    sourceId: `${input.triggerEntryId}:${input.customerAccountId}`,
    idempotencyKey: `offset:${input.triggerEntryId}:${input.customerAccountId}`,
    effectiveDate: input.effectiveDate,
    actorId: input.actorId,
    description:
      deltaA < 0
        ? "Prepaid credit applied to the amount owed"
        : "Amount owed cleared; the balance is now prepaid credit",
    lines,
  });
}
