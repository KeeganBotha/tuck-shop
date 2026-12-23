import "server-only";
import { todayInAppTz } from "@/lib/server/dates";
import { verifyAdmin } from "@/lib/server/session";
import { autocommit } from "@/lib/server/tx";
import * as engine from "./payments.engine";
import { listPendingClaims as listPendingClaimRows, type PendingClaim } from "./payments.provider";
import type {
  ApprovePaymentPayload,
  RecordPaymentPayload,
  RefundPrepaidPayload,
  RejectPaymentPayload,
} from "./payments.schemas";
import type { PaymentDto, RefundDto } from "./payments.types";

// Admin-only payment work (SPEC rule 4). Every function asserts ADMIN first;
// the actor and every date come from the session and the clock, never from
// the caller. The engine writes the audit row with the posting (rule 14).

export async function listPendingClaims(limit: number): Promise<{ claims: PendingClaim[]; total: number }> {
  await verifyAdmin();
  return listPendingClaimRows(autocommit(), limit);
}

export async function approvePayment(input: ApprovePaymentPayload): Promise<{ payment: PaymentDto; entryId: string }> {
  const admin = await verifyAdmin();
  const { payment, entry } = await engine.approvePayment({
    paymentId: input.paymentId,
    externalRef: input.externalRef,
    verifiedById: admin.userId,
    effectiveDate: todayInAppTz(),
  });
  return { payment, entryId: entry.id };
}

export async function rejectPayment(input: RejectPaymentPayload): Promise<PaymentDto> {
  const admin = await verifyAdmin();
  return engine.rejectPayment({ paymentId: input.paymentId, reason: input.reason, verifiedById: admin.userId });
}

/** A payment the owner has already checked: verified and posted in one step. */
export async function recordPayment(input: RecordPaymentPayload): Promise<{ payment: PaymentDto; entryId: string }> {
  const admin = await verifyAdmin();
  const { payment, entry } = await engine.recordDirectPayment({
    idempotencyKey: input.requestId,
    customerAccountId: input.customerAccountId,
    actorId: admin.userId,
    method: input.method,
    amountCents: input.amount,
    externalRef: input.externalRef,
    note: input.note,
    effectiveDate: todayInAppTz(),
  });
  return { payment, entryId: entry.id };
}

export async function refundPrepaid(input: RefundPrepaidPayload): Promise<{ refund: RefundDto; entryId: string }> {
  const admin = await verifyAdmin();
  const { refund, entry } = await engine.refundPrepaid({
    idempotencyKey: input.requestId,
    customerAccountId: input.customerAccountId,
    actorId: admin.userId,
    amountCents: input.amount,
    paidFrom: input.paidFrom,
    reason: input.reason,
    effectiveDate: todayInAppTz(),
  });
  return { refund, entryId: entry.id };
}
