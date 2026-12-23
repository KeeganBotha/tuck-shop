import "server-only";
import { LIMIT_STEP } from "@/lib/pagination";
import { todayInAppTz } from "@/lib/server/dates";
import { autocommit } from "@/lib/server/tx";
import { verifyCustomer } from "@/app/(app)/_data/access.service";
import { customerPosition } from "@/app/(app)/admin/accounting/_data/subledger.engine";
import { submitClaim } from "@/app/(app)/admin/payments/_data/payments.engine";
import { listCustomerPayments } from "@/app/(app)/admin/payments/_data/payments.provider";
import type { PaymentDto } from "@/app/(app)/admin/payments/_data/payments.types";
import type { PaymentClaimPayload } from "./shop.schemas";
import type { Balance, PaymentClaim } from "./shop.types";

// The customer's own money: balance, and claims that they have paid. Scoped
// to the session's account; no function takes a customer id (SPEC E1).

function toClaim(payment: PaymentDto): PaymentClaim {
  return {
    id: payment.id,
    method: payment.method,
    amountCents: payment.amountCents,
    reference: payment.reference,
    date: payment.claimedOn,
    status: payment.status,
    decisionReason: payment.decisionReason,
  };
}

export async function getBalance(): Promise<Balance> {
  const customer = await verifyCustomer();
  const position = await customerPosition(autocommit(), customer.customerAccountId);
  return {
    balanceCents: position.balanceCents,
    prepaidCents: position.prepaidCents,
    owedCents: position.receivableCents,
    creditLimitCents: position.creditLimitCents,
    buyingPowerCents: position.buyingPowerCents,
  };
}

/** "I have paid": stays PENDING and adds nothing to the balance until the owner verifies it (SPEC rule 4). */
export async function submitPaymentClaim(input: PaymentClaimPayload): Promise<PaymentClaim> {
  const customer = await verifyCustomer();
  const { payment } = await submitClaim({
    idempotencyKey: input.requestId,
    customerAccountId: customer.customerAccountId,
    submittedById: customer.userId,
    method: input.method,
    amountCents: input.amount,
    reference: input.reference,
    claimedOn: input.paidOn,
    note: input.note,
    today: todayInAppTz(),
  });
  return toClaim(payment);
}

export async function listMyClaims(limit: number): Promise<PaymentClaim[]> {
  const customer = await verifyCustomer();
  const payments = await listCustomerPayments(autocommit(), customer.customerAccountId, limit);
  return payments.map(toClaim);
}

/** The most recent claims for the history page. */
export async function getMyClaimsPage(): Promise<PaymentClaim[]> {
  return listMyClaims(LIMIT_STEP);
}
