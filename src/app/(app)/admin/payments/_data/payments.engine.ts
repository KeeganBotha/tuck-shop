import "server-only";
import { DomainError } from "@/lib/server/domain-error";
import { isIdempotencyKey, requestHash } from "@/lib/server/request-hash";
import { withSerializableTx, withUniqueRetry } from "@/lib/server/tx";
import { insertAuditEvent } from "@/app/(app)/admin/_data/audit.provider";
import { ACCOUNT } from "@/lib/shared/chart-of-accounts";
import { ISO_DATE_PATTERN } from "@/lib/shared/dates";
import { MAX_CENTS, isCents } from "@/lib/shared/money";
import { findPostedEntry, postEntry } from "@/app/(app)/admin/accounting/_data/ledger.engine";
import type { PostedEntry } from "@/app/(app)/admin/accounting/_data/ledger.types";
import { FUNDS_CODE_BY_METHOD, paymentLines, prepaidRefundLines } from "@/app/(app)/admin/accounting/_data/postings";
import { allocatePayment, lockCustomerPosition } from "@/app/(app)/admin/accounting/_data/subledger.engine";
import { findCustomerById, touchCustomer } from "@/app/(app)/admin/accounting/_data/subledger.provider";
import {
  decidePayment,
  findPaymentByKey,
  findRefundByKey,
  findSimilarClaims,
  findVerifiedByExternalRef,
  insertPayment,
  insertRefund,
  lockPayment,
} from "./payments.provider";
import type {
  ApprovePaymentInput,
  DirectPaymentInput,
  PaymentDto,
  RefundDto,
  RefundPrepaidInput,
  RejectPaymentInput,
  SubmitClaimInput,
} from "./payments.types";

// Payment flows (SPEC rule 4, A07, A09, A21): a claim is PENDING and posts
// nothing; approve/reject happens once under locks on the payment and the
// customer; approval posts the journal and flips the status atomically;
// rejection needs a reason and posts nothing. Cash refunds of unused prepaid
// credit never take P below zero.

function assertAmount(amountCents: number): void {
  if (!isCents(amountCents) || amountCents < 1 || amountCents > MAX_CENTS) {
    throw new DomainError("VALIDATION", "Enter an amount from R0.01 to R100 000.00.");
  }
}

function clean(text: string | null | undefined, max: number): string | null {
  const trimmed = text?.trim() ?? "";
  if (trimmed.length > max) throw new DomainError("VALIDATION", `Keep this under ${max} characters.`);
  return trimmed === "" ? null : trimmed;
}

export type ClaimResult = { payment: PaymentDto; possibleDuplicates: PaymentDto[]; replayed: boolean };

export async function submitClaim(input: SubmitClaimInput): Promise<ClaimResult> {
  if (!isIdempotencyKey(input.idempotencyKey)) throw new DomainError("VALIDATION", "Missing request id; reload and try again.");
  assertAmount(input.amountCents);
  if (!ISO_DATE_PATTERN.test(input.claimedOn) || !ISO_DATE_PATTERN.test(input.today)) throw new DomainError("VALIDATION", "Invalid date.");
  if (input.claimedOn > input.today) throw new DomainError("VALIDATION", "The payment date cannot be in the future.");
  const reference = clean(input.reference, 80);
  const note = clean(input.note, 500);
  const payload = { customerAccountId: input.customerAccountId, method: input.method, amountCents: input.amountCents, reference, claimedOn: input.claimedOn, note };
  const hash = requestHash(payload);

  return withUniqueRetry(() => withSerializableTx(async (tx) => {
    const existing = await findPaymentByKey(tx, input.idempotencyKey);
    if (existing) {
      const same =
        existing.submittedById === input.submittedById &&
        requestHash({ customerAccountId: existing.customerAccountId, method: existing.method, amountCents: existing.amountCents, reference: existing.reference, claimedOn: existing.claimedOn, note: existing.note }) === hash;
      if (!same) throw new DomainError("IDEMPOTENCY_CONFLICT", "This request id was already used for a different claim.");
      return { payment: existing, possibleDuplicates: [], replayed: true };
    }
    const customer = await findCustomerById(tx, input.customerAccountId);
    if (!customer) throw new DomainError("NOT_FOUND", "That customer does not exist.");
    if (customer.status !== "ACTIVE") throw new DomainError("FORBIDDEN", "This account is disabled.");

    const possibleDuplicates = await findSimilarClaims(tx, payload);
    const payment = await insertPayment(tx, {
      ...payload,
      status: "PENDING",
      submittedById: input.submittedById,
      verifiedById: null,
      decidedAt: null,
      externalRef: null,
      idempotencyKey: input.idempotencyKey,
    });
    return { payment, possibleDuplicates, replayed: false };
  }), "idempotencyKey");
}

export type ApprovalResult = { payment: PaymentDto; entry: PostedEntry; replayed: boolean };

export async function approvePayment(input: ApprovePaymentInput): Promise<ApprovalResult> {
  if (!ISO_DATE_PATTERN.test(input.effectiveDate)) throw new DomainError("VALIDATION", "Invalid date.");
  const externalRef = clean(input.externalRef, 120);

  return withSerializableTx(async (tx) => {
    const payment = await lockPayment(tx, input.paymentId);
    if (!payment) throw new DomainError("NOT_FOUND", "That payment does not exist.");
    if (payment.status === "VERIFIED") {
      // A09: a repeated approval returns the one posting, never a second.
      const entry = await findPostedEntry(tx, `payment:${payment.id}`);
      return { payment, entry, replayed: true };
    }
    if (payment.status === "REJECTED") throw new DomainError("VALIDATION", "This claim was rejected; ask the customer to submit it again.");

    if (externalRef) {
      const clash = await findVerifiedByExternalRef(tx, payment.method, externalRef);
      if (clash) throw new DomainError("VALIDATION", `Reference ${externalRef} was already verified on another payment (A21).`);
    }

    const position = await lockCustomerPosition(tx, payment.customerAccountId);
    const allocation = allocatePayment(position, payment.amountCents);
    const entry = await postEntry(tx, paymentEntryInput(payment, externalRef, input.effectiveDate, allocation));
    const decided = await decidePayment(tx, payment.id, { status: "VERIFIED", verifiedById: input.verifiedById, decisionReason: null, externalRef });
    await touchCustomer(tx, payment.customerAccountId);
    await insertAuditEvent(tx, {
      actorId: input.verifiedById,
      entity: "payment",
      entityId: payment.id,
      action: "PAYMENT_APPROVED",
      metadata: { amountCents: payment.amountCents, method: payment.method, entryId: entry.id },
    });
    return { payment: decided, entry, replayed: false };
  });
}

export async function rejectPayment(input: RejectPaymentInput): Promise<PaymentDto> {
  const reason = clean(input.reason, 500);
  if (!reason) throw new DomainError("REASON_REQUIRED", "Tell the customer why the claim was rejected.");
  return withSerializableTx(async (tx) => {
    const payment = await lockPayment(tx, input.paymentId);
    if (!payment) throw new DomainError("NOT_FOUND", "That payment does not exist.");
    if (payment.status === "REJECTED") return payment;
    if (payment.status === "VERIFIED") throw new DomainError("VALIDATION", "This payment was already verified; reverse its journal entry instead.");
    const rejected = await decidePayment(tx, payment.id, { status: "REJECTED", verifiedById: input.verifiedById, decisionReason: reason, externalRef: null });
    await insertAuditEvent(tx, {
      actorId: input.verifiedById,
      entity: "payment",
      entityId: payment.id,
      action: "PAYMENT_REJECTED",
      metadata: { amountCents: payment.amountCents, method: payment.method },
    });
    return rejected;
  });
}

/** Admin records a payment they have already verified: VERIFIED + posted in one transaction. */
export async function recordDirectPayment(input: DirectPaymentInput): Promise<ApprovalResult> {
  if (!isIdempotencyKey(input.idempotencyKey)) throw new DomainError("VALIDATION", "Missing request id; reload and try again.");
  assertAmount(input.amountCents);
  if (!ISO_DATE_PATTERN.test(input.effectiveDate)) throw new DomainError("VALIDATION", "Invalid date.");
  const externalRef = clean(input.externalRef, 120);
  const note = clean(input.note, 500);
  const hash = requestHash({ customerAccountId: input.customerAccountId, method: input.method, amountCents: input.amountCents, externalRef, note, effectiveDate: input.effectiveDate });

  return withUniqueRetry(() => withSerializableTx(async (tx) => {
    const existing = await findPaymentByKey(tx, input.idempotencyKey);
    if (existing) {
      const same = existing.submittedById === input.actorId && requestHash({ customerAccountId: existing.customerAccountId, method: existing.method, amountCents: existing.amountCents, externalRef: existing.externalRef, note: existing.note, effectiveDate: existing.claimedOn }) === hash;
      if (!same) throw new DomainError("IDEMPOTENCY_CONFLICT", "This request id was already used for a different payment.");
      const entry = await findPostedEntry(tx, `payment:${existing.id}`);
      return { payment: existing, entry, replayed: true };
    }
    if (externalRef && (await findVerifiedByExternalRef(tx, input.method, externalRef))) {
      throw new DomainError("VALIDATION", `Reference ${externalRef} was already verified on another payment (A21).`);
    }
    const position = await lockCustomerPosition(tx, input.customerAccountId);
    if (position.status !== "ACTIVE") throw new DomainError("FORBIDDEN", "This account is disabled.");
    const payment = await insertPayment(tx, {
      customerAccountId: input.customerAccountId,
      method: input.method,
      amountCents: input.amountCents,
      reference: null,
      claimedOn: input.effectiveDate,
      note,
      status: "VERIFIED",
      submittedById: input.actorId,
      verifiedById: input.actorId,
      decidedAt: new Date(),
      externalRef,
      idempotencyKey: input.idempotencyKey,
    });
    const allocation = allocatePayment(position, payment.amountCents);
    const entry = await postEntry(tx, paymentEntryInput(payment, externalRef, input.effectiveDate, allocation));
    await touchCustomer(tx, input.customerAccountId);
    await insertAuditEvent(tx, {
      actorId: input.actorId,
      entity: "payment",
      entityId: payment.id,
      action: "PAYMENT_RECORDED",
      metadata: { amountCents: payment.amountCents, method: payment.method, entryId: entry.id },
    });
    return { payment, entry, replayed: false };
  }), "idempotencyKey");
}

function paymentEntryInput(
  payment: PaymentDto,
  externalRef: string | null,
  effectiveDate: string,
  allocation: { receivableSettledCents: number; prepaidAddedCents: number },
) {
  return {
    eventType: "PAYMENT_VERIFIED" as const,
    sourceType: "payment",
    sourceId: payment.id,
    idempotencyKey: `payment:${payment.id}`,
    effectiveDate,
    actorId: payment.verifiedById ?? payment.submittedById,
    description: `${payment.method} payment verified${externalRef ? ` (${externalRef})` : ""}`,
    lines: paymentLines({ customerAccountId: payment.customerAccountId, fundsCode: FUNDS_CODE_BY_METHOD[payment.method], ...allocation }),
  };
}

export type RefundResult = { refund: RefundDto; entry: PostedEntry; replayed: boolean };

/** Pay out unused prepaid credit (SPEC): P must stay ≥ 0, so over-refunding is impossible. */
export async function refundPrepaid(input: RefundPrepaidInput): Promise<RefundResult> {
  if (!isIdempotencyKey(input.idempotencyKey)) throw new DomainError("VALIDATION", "Missing request id; reload and try again.");
  assertAmount(input.amountCents);
  if (!ISO_DATE_PATTERN.test(input.effectiveDate)) throw new DomainError("VALIDATION", "Invalid date.");
  const reason = clean(input.reason, 500);
  if (!reason) throw new DomainError("REASON_REQUIRED", "Say why the credit is being paid out.");
  const hash = requestHash({ customerAccountId: input.customerAccountId, amountCents: input.amountCents, paidFrom: input.paidFrom, reason });

  return withUniqueRetry(() => withSerializableTx(async (tx) => {
    const existing = await findRefundByKey(tx, input.idempotencyKey);
    if (existing) {
      if (existing.actorId !== input.actorId || requestHash({ customerAccountId: existing.customerAccountId, amountCents: existing.amountCents, paidFrom: existing.paidFrom, reason: existing.reason }) !== hash) {
        throw new DomainError("IDEMPOTENCY_CONFLICT", "This request id was already used for a different refund.");
      }
      const entry = await findPostedEntry(tx, `customer_refund:${existing.id}`);
      return { refund: existing, entry, replayed: true };
    }
    const position = await lockCustomerPosition(tx, input.customerAccountId);
    if (input.amountCents > position.prepaidCents) {
      throw new DomainError("INSUFFICIENT_FUNDS", `Only ${position.prepaidCents} cents of prepaid credit can be refunded.`);
    }
    const refund = await insertRefund(tx, {
      customerAccountId: input.customerAccountId,
      amountCents: input.amountCents,
      paidFrom: input.paidFrom,
      reason,
      actorId: input.actorId,
      idempotencyKey: input.idempotencyKey,
    });
    const entry = await postEntry(tx, refundEntryInput(refund, input.effectiveDate));
    await touchCustomer(tx, input.customerAccountId);
    await insertAuditEvent(tx, {
      actorId: input.actorId,
      entity: "customer_refund",
      entityId: refund.id,
      action: "PREPAID_REFUNDED",
      metadata: { amountCents: refund.amountCents, paidFrom: refund.paidFrom, entryId: entry.id },
    });
    return { refund, entry, replayed: false };
  }), "idempotencyKey");
}

function refundEntryInput(refund: RefundDto, effectiveDate: string) {
  return {
    eventType: "REFUND" as const,
    sourceType: "customer_refund",
    sourceId: refund.id,
    idempotencyKey: `customer_refund:${refund.id}`,
    effectiveDate,
    actorId: refund.actorId,
    description: `Prepaid credit refunded: ${refund.reason}`,
    reason: refund.reason,
    lines: prepaidRefundLines({
      customerAccountId: refund.customerAccountId,
      amountCents: refund.amountCents,
      fundsCode: refund.paidFrom === "CASH_BOX" ? ACCOUNT.CASH_BOX : ACCOUNT.BANK,
    }),
  };
}
