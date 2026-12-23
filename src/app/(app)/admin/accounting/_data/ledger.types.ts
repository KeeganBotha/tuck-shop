import type { IsoDate } from "@/lib/shared/dates";

// Shapes the ledger engine speaks (no Prisma types above the provider).

/** The closed list of journal event types (SPEC JournalEntry.eventType). */
export const EVENT_TYPES = [
  "OPENING",
  "SALE",
  "PAYMENT_VERIFIED",
  "STOCK_RECEIPT",
  "RETURN",
  "REFUND",
  "REVERSAL",
  "STOCK_LOSS",
  "OWNER_WITHDRAWAL",
  "COUNT_SURPLUS",
  "COUNT_SHORTAGE",
  "CASH_EVENT",
  "MANUAL_ADJUSTMENT",
  "SUBLEDGER_OFFSET",
] as const;

export type EventType = (typeof EVENT_TYPES)[number];

/** One line as the engine receives it: by account CODE, one side only. */
export type PostLine = {
  code: number;
  debitCents?: number;
  creditCents?: number;
  /** Required on 1100/2100, forbidden elsewhere (DB trigger + engine check). */
  customerAccountId?: string;
  memo?: string;
};

export type PostEntryInput = {
  eventType: EventType;
  sourceType: string;
  sourceId: string;
  idempotencyKey: string;
  effectiveDate: IsoDate;
  actorId: string;
  description: string;
  reason?: string;
  reversalOfId?: string;
  lines: PostLine[];
};

export type PostedLine = {
  id: string;
  accountId: string;
  code: number;
  debitCents: number;
  creditCents: number;
  customerAccountId: string | null;
  memo: string | null;
};

export type PostedEntry = {
  id: string;
  sequence: number;
  eventType: string;
  sourceType: string;
  sourceId: string;
  idempotencyKey: string;
  effectiveDate: IsoDate;
  actorId: string;
  description: string;
  reason: string | null;
  reversalOfId: string | null;
  /** Set when a later entry fully reverses this one. */
  reversedById: string | null;
  periodId: string;
  lines: PostedLine[];
};

export type PeriodStatus = "OPEN" | "CLOSED";

export type PeriodDto = {
  id: string;
  startDate: IsoDate;
  endDate: IsoDate;
  status: PeriodStatus;
  closedAt: Date | null;
  closedBy: string | null;
};

export type AccountDto = {
  id: string;
  code: number;
  name: string;
  type: string;
  normalSide: "DEBIT" | "CREDIT";
  isControl: boolean;
  active: boolean;
};

/** A trial-balance row: raw column totals and the balance signed by normal side. */
export type AccountBalance = AccountDto & {
  debitCents: number;
  creditCents: number;
  /** Positive when the account carries its normal side. */
  balanceCents: number;
};
