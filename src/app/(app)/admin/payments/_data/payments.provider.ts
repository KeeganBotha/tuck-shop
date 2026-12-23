import "server-only";
import { clientOf } from "@/lib/server/db";
import type { Tx } from "@/lib/server/tx";
import { fromIsoDate, toIsoDate, type IsoDate } from "@/lib/shared/dates";
import type { PaymentDto, PaymentMethod, PaymentStatus, RefundDto } from "./payments.types";

// Payment and refund database access. Customer reads are keyed by the
// customer's own account id (resolved from the session, SPEC E1).

const paymentSelect = {
  id: true,
  customerAccountId: true,
  method: true,
  amountCents: true,
  reference: true,
  claimedOn: true,
  note: true,
  status: true,
  submittedById: true,
  verifiedById: true,
  decidedAt: true,
  decisionReason: true,
  externalRef: true,
  idempotencyKey: true,
} as const;

type PaymentRow = Omit<PaymentDto, "claimedOn"> & { claimedOn: Date };

function toDto(row: PaymentRow): PaymentDto {
  return { ...row, claimedOn: toIsoDate(row.claimedOn) };
}

export async function findPaymentByKey(tx: Tx, idempotencyKey: string): Promise<PaymentDto | null> {
  const row = await clientOf(tx).payment.findUnique({ where: { idempotencyKey }, select: paymentSelect });
  return row ? toDto(row) : null;
}

export async function findPaymentById(tx: Tx, id: string): Promise<PaymentDto | null> {
  const row = await clientOf(tx).payment.findUnique({ where: { id }, select: paymentSelect });
  return row ? toDto(row) : null;
}

/** Row lock: approve/reject happens once (SPEC rule 4). Returns the locked row's status. */
export async function lockPayment(tx: Tx, id: string): Promise<PaymentDto | null> {
  const rows = await clientOf(tx).$queryRaw<PaymentRow[]>`
    SELECT "id", "customerAccountId", "method", "amountCents", "reference", "claimedOn", "note", "status",
           "submittedById", "verifiedById", "decidedAt", "decisionReason", "externalRef", "idempotencyKey"
    FROM "payment" WHERE "id" = ${id} FOR UPDATE
  `;
  return rows[0] ? toDto(rows[0]) : null;
}

export async function findVerifiedByExternalRef(tx: Tx, method: PaymentMethod, externalRef: string): Promise<PaymentDto | null> {
  const row = await clientOf(tx).payment.findUnique({
    where: { method_externalRef: { method, externalRef } },
    select: paymentSelect,
  });
  return row ? toDto(row) : null;
}

export type InsertPaymentData = {
  customerAccountId: string;
  method: PaymentMethod;
  amountCents: number;
  reference: string | null;
  claimedOn: IsoDate;
  note: string | null;
  status: PaymentStatus;
  submittedById: string;
  verifiedById: string | null;
  decidedAt: Date | null;
  externalRef: string | null;
  idempotencyKey: string;
};

export async function insertPayment(tx: Tx, data: InsertPaymentData): Promise<PaymentDto> {
  const row = await clientOf(tx).payment.create({
    data: { ...data, claimedOn: fromIsoDate(data.claimedOn) },
    select: paymentSelect,
  });
  return toDto(row);
}

export async function decidePayment(
  tx: Tx,
  id: string,
  decision: { status: "VERIFIED" | "REJECTED"; verifiedById: string; decisionReason: string | null; externalRef: string | null },
): Promise<PaymentDto> {
  const row = await clientOf(tx).payment.update({
    where: { id },
    data: { ...decision, decidedAt: new Date() },
    select: paymentSelect,
  });
  return toDto(row);
}

/** Possible duplicates of a claim: same customer, method and amount, any status (A21: flagged for review). */
export async function findSimilarClaims(tx: Tx, claim: { customerAccountId: string; method: PaymentMethod; amountCents: number; claimedOn: IsoDate }): Promise<PaymentDto[]> {
  const rows = await clientOf(tx).payment.findMany({
    where: {
      customerAccountId: claim.customerAccountId,
      method: claim.method,
      amountCents: claim.amountCents,
      claimedOn: fromIsoDate(claim.claimedOn),
      status: { not: "REJECTED" },
    },
    select: paymentSelect,
  });
  return rows.map(toDto);
}

export async function listPendingPayments(tx: Tx, limit: number): Promise<PaymentDto[]> {
  const rows = await clientOf(tx).payment.findMany({
    where: { status: "PENDING" },
    select: paymentSelect,
    orderBy: { claimedOn: "asc" },
    take: limit,
  });
  return rows.map(toDto);
}

export async function listCustomerPayments(tx: Tx, customerAccountId: string, limit: number): Promise<PaymentDto[]> {
  const rows = await clientOf(tx).payment.findMany({
    where: { customerAccountId },
    select: paymentSelect,
    orderBy: { claimedOn: "desc" },
    take: limit,
  });
  return rows.map(toDto);
}

export type PendingClaim = PaymentDto & {
  customerName: string;
  /** Other claims from the same customer with the same method, amount and date (A21: review before approving). */
  lookAlikes: number;
};

/** The verification queue, oldest first, with the customer's name and a duplicate warning. */
export async function listPendingClaims(tx: Tx, limit: number): Promise<{ claims: PendingClaim[]; total: number }> {
  const client = clientOf(tx);
  const [rows, total] = await Promise.all([
    client.payment.findMany({
      where: { status: "PENDING" },
      select: { ...paymentSelect, customerAccount: { select: { displayName: true } } },
      orderBy: [{ claimedOn: "asc" }, { id: "asc" }],
      take: limit,
    }),
    client.payment.count({ where: { status: "PENDING" } }),
  ]);
  const claims: PendingClaim[] = [];
  for (const { customerAccount, ...row } of rows) {
    const similar = await client.payment.count({
      where: {
        id: { not: row.id },
        customerAccountId: row.customerAccountId,
        method: row.method,
        amountCents: row.amountCents,
        claimedOn: row.claimedOn,
        status: { not: "REJECTED" },
      },
    });
    claims.push({ ...toDto(row), customerName: customerAccount.displayName, lookAlikes: similar });
  }
  return { claims, total };
}

// ——— refunds ———

const refundSelect = { id: true, customerAccountId: true, amountCents: true, paidFrom: true, reason: true, actorId: true, idempotencyKey: true } as const;

export async function findRefundByKey(tx: Tx, idempotencyKey: string): Promise<RefundDto | null> {
  const row = await clientOf(tx).customerRefund.findUnique({ where: { idempotencyKey }, select: refundSelect });
  return row ? (row as RefundDto) : null;
}

export async function insertRefund(tx: Tx, data: Omit<RefundDto, "id">): Promise<RefundDto> {
  const row = await clientOf(tx).customerRefund.create({ data, select: refundSelect });
  return row as RefundDto;
}
