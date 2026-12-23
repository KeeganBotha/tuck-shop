import type { IsoDate } from "@/lib/shared/dates";

export type FundsSource = "CASH_BOX" | "BANK" | "ZAPPER_CLEARING" | "PAYABLE" | "OWNER_PERSONAL";

export const CASH_EVENT_KINDS = [
  "OWNER_CONTRIBUTION",
  "OWNER_DRAWING",
  "EXPENSE",
  "SUPPLIER_PAYMENT",
  "ZAPPER_SETTLEMENT",
  "TRANSFER",
] as const;

export type CashEventKind = (typeof CASH_EVENT_KINDS)[number];

/** Expense accounts an EXPENSE event may debit (SPEC posting matrix: 5200–5500). */
export const EXPENSE_CODES = [5200, 5300, 5400, 5500] as const;

export type RecordCashEventInput = {
  idempotencyKey: string;
  actorId: string;
  kind: CashEventKind;
  /** Gross amount; for a Zapper settlement the gross before the fee. */
  amountCents: number;
  feeCents: number;
  fromSource: FundsSource | null;
  toSource: FundsSource | null;
  expenseCode: number | null;
  supplierId: string | null;
  description: string;
  effectiveDate: IsoDate;
};

export type CashEventDto = {
  id: string;
  kind: CashEventKind;
  amountCents: number;
  feeCents: number;
  fromSource: FundsSource | null;
  toSource: FundsSource | null;
  expenseCode: number | null;
  supplierId: string | null;
  description: string;
  effectiveDate: IsoDate;
  actorId: string;
  idempotencyKey: string;
};
