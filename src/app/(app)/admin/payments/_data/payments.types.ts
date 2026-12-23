import type { IsoDate } from "@/lib/shared/dates";

export type PaymentMethod = "CASH" | "EFT" | "ZAPPER";
export type PaymentStatus = "PENDING" | "VERIFIED" | "REJECTED";

export type PaymentDto = {
  id: string;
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
  decisionReason: string | null;
  externalRef: string | null;
  idempotencyKey: string;
};

export type SubmitClaimInput = {
  idempotencyKey: string;
  /** The customer's own account (resolved from the session) or, for admin, any customer. */
  customerAccountId: string;
  submittedById: string;
  method: PaymentMethod;
  amountCents: number;
  reference: string | null;
  claimedOn: IsoDate;
  note: string | null;
  /** Today in APP_TIMEZONE: a claim cannot be dated in the future. */
  today: IsoDate;
};

export type ApprovePaymentInput = {
  paymentId: string;
  verifiedById: string;
  /** The reference as seen on the statement / Zapper app; unique per method. */
  externalRef: string | null;
  effectiveDate: IsoDate;
};

export type RejectPaymentInput = {
  paymentId: string;
  verifiedById: string;
  reason: string;
};

export type DirectPaymentInput = {
  idempotencyKey: string;
  customerAccountId: string;
  actorId: string;
  method: PaymentMethod;
  amountCents: number;
  externalRef: string | null;
  note: string | null;
  effectiveDate: IsoDate;
};

export type RefundPrepaidInput = {
  idempotencyKey: string;
  customerAccountId: string;
  actorId: string;
  amountCents: number;
  paidFrom: "CASH_BOX" | "BANK";
  reason: string;
  effectiveDate: IsoDate;
};

export type RefundDto = {
  id: string;
  customerAccountId: string;
  amountCents: number;
  paidFrom: "CASH_BOX" | "BANK";
  reason: string;
  actorId: string;
  idempotencyKey: string;
};
