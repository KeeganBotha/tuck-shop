import "server-only";
import { insertAuditEvent } from "@/app/(app)/admin/_data/audit.provider";
import { DomainError } from "@/lib/server/domain-error";
import { isIdempotencyKey, requestHash } from "@/lib/server/request-hash";
import { withSerializableTx, withUniqueRetry } from "@/lib/server/tx";
import { ACCOUNT } from "@/lib/shared/chart-of-accounts";
import { ISO_DATE_PATTERN } from "@/lib/shared/dates";
import { MAX_CENTS, isCents } from "@/lib/shared/money";
import { findPostedEntry, postEntry } from "@/app/(app)/admin/accounting/_data/ledger.engine";
import type { PostLine, PostedEntry } from "@/app/(app)/admin/accounting/_data/ledger.types";
import { CREDIT_CODE_BY_FUNDS_SOURCE, zapperSettlementLines } from "@/app/(app)/admin/accounting/_data/postings";
import { findCashEventByKey, insertCashEvent, supplierExists } from "./money.provider";
import { EXPENSE_CODES, type CashEventDto, type FundsSource, type RecordCashEventInput } from "./money.types";

// Admin-entered non-sale money events (SPEC posting matrix): owner capital
// and drawings, expenses, supplier payments, Zapper settlements, transfers.
// One CashEvent row + one journal entry per event, idempotent by key.

const MONEY_SOURCES: FundsSource[] = ["CASH_BOX", "BANK"];

function requireSource(source: FundsSource | null, allowed: FundsSource[], label: string): FundsSource {
  if (!source || !allowed.includes(source)) {
    throw new DomainError("VALIDATION", `${label} must be one of: ${allowed.join(", ").toLowerCase().replace(/_/g, " ")}.`);
  }
  return source;
}

/** Pure: the posting-matrix lines for a cash event, after its rules are checked. */
export function cashEventLines(event: Pick<CashEventDto, "kind" | "amountCents" | "feeCents" | "fromSource" | "toSource" | "expenseCode">): PostLine[] {
  switch (event.kind) {
    case "OWNER_CONTRIBUTION":
      return [
        { code: CREDIT_CODE_BY_FUNDS_SOURCE[event.toSource!], debitCents: event.amountCents },
        { code: ACCOUNT.OWNER_CAPITAL, creditCents: event.amountCents },
      ];
    case "OWNER_DRAWING":
      return [
        { code: ACCOUNT.OWNER_DRAWINGS, debitCents: event.amountCents },
        { code: CREDIT_CODE_BY_FUNDS_SOURCE[event.fromSource!], creditCents: event.amountCents },
      ];
    case "EXPENSE":
      return [
        { code: event.expenseCode!, debitCents: event.amountCents },
        { code: CREDIT_CODE_BY_FUNDS_SOURCE[event.fromSource!], creditCents: event.amountCents },
      ];
    case "SUPPLIER_PAYMENT":
      return [
        { code: ACCOUNT.ACCOUNTS_PAYABLE, debitCents: event.amountCents },
        { code: CREDIT_CODE_BY_FUNDS_SOURCE[event.fromSource!], creditCents: event.amountCents },
      ];
    case "ZAPPER_SETTLEMENT":
      return zapperSettlementLines(event.amountCents, event.feeCents);
    case "TRANSFER":
      return [
        { code: CREDIT_CODE_BY_FUNDS_SOURCE[event.toSource!], debitCents: event.amountCents },
        { code: CREDIT_CODE_BY_FUNDS_SOURCE[event.fromSource!], creditCents: event.amountCents },
      ];
  }
}

function cashEventPayload(event: Omit<CashEventDto, "id" | "actorId" | "idempotencyKey">) {
  return {
    kind: event.kind,
    amountCents: event.amountCents,
    feeCents: event.feeCents,
    fromSource: event.fromSource,
    toSource: event.toSource,
    expenseCode: event.expenseCode,
    supplierId: event.supplierId,
    description: event.description,
    effectiveDate: event.effectiveDate,
  };
}

export type CashEventResult = { event: CashEventDto; entry: PostedEntry; replayed: boolean };

export async function recordCashEvent(input: RecordCashEventInput): Promise<CashEventResult> {
  if (!isIdempotencyKey(input.idempotencyKey)) throw new DomainError("VALIDATION", "Missing request id; reload and try again.");
  if (!ISO_DATE_PATTERN.test(input.effectiveDate)) throw new DomainError("VALIDATION", "Invalid date.");
  if (!isCents(input.amountCents) || input.amountCents < 1 || input.amountCents > MAX_CENTS) {
    throw new DomainError("VALIDATION", "Enter an amount from R0.01 to R100 000.00.");
  }
  if (!isCents(input.feeCents) || input.feeCents < 0) throw new DomainError("VALIDATION", "A fee must be zero or more.");
  const description = input.description.trim();
  if (!description) throw new DomainError("VALIDATION", "Describe the event.");
  if (description.length > 200) throw new DomainError("VALIDATION", "Keep the description under 200 characters.");

  // Per-kind rules (which sources make sense, what else is required).
  const event: Omit<CashEventDto, "id"> = {
    kind: input.kind,
    amountCents: input.amountCents,
    feeCents: 0,
    fromSource: null,
    toSource: null,
    expenseCode: null,
    supplierId: null,
    description,
    effectiveDate: input.effectiveDate,
    actorId: input.actorId,
    idempotencyKey: input.idempotencyKey,
  };
  switch (input.kind) {
    case "OWNER_CONTRIBUTION":
      event.toSource = requireSource(input.toSource, MONEY_SOURCES, "Paid into");
      break;
    case "OWNER_DRAWING":
      event.fromSource = requireSource(input.fromSource, MONEY_SOURCES, "Taken from");
      break;
    case "EXPENSE":
      if (!input.expenseCode || !(EXPENSE_CODES as readonly number[]).includes(input.expenseCode)) {
        throw new DomainError("VALIDATION", "Choose an expense account (payment fees, transport, operating, depreciation).");
      }
      event.expenseCode = input.expenseCode;
      event.fromSource = requireSource(input.fromSource, [...MONEY_SOURCES, "PAYABLE"], "Paid from");
      break;
    case "SUPPLIER_PAYMENT":
      if (!input.supplierId) throw new DomainError("VALIDATION", "Choose the supplier being paid.");
      event.supplierId = input.supplierId;
      event.fromSource = requireSource(input.fromSource, [...MONEY_SOURCES, "OWNER_PERSONAL"], "Paid from");
      break;
    case "ZAPPER_SETTLEMENT":
      if (input.feeCents >= input.amountCents) throw new DomainError("VALIDATION", "The fee must be less than the gross amount.");
      event.feeCents = input.feeCents;
      event.fromSource = "ZAPPER_CLEARING";
      event.toSource = "BANK";
      break;
    case "TRANSFER":
      event.fromSource = requireSource(input.fromSource, MONEY_SOURCES, "From");
      event.toSource = requireSource(input.toSource, MONEY_SOURCES, "To");
      if (event.fromSource === event.toSource) throw new DomainError("VALIDATION", "Transfer between two different places.");
      break;
    default:
      throw new DomainError("VALIDATION", "Unknown event kind.");
  }
  const hash = requestHash(cashEventPayload(event));

  return withUniqueRetry(() => withSerializableTx(async (tx) => {
    const existing = await findCashEventByKey(tx, input.idempotencyKey);
    if (existing) {
      if (existing.actorId !== input.actorId || requestHash(cashEventPayload(existing)) !== hash) {
        throw new DomainError("IDEMPOTENCY_CONFLICT", "This request id was already used for a different event.");
      }
      return { event: existing, entry: await findPostedEntry(tx, `cash_event:${existing.id}`), replayed: true };
    }
    if (event.supplierId && !(await supplierExists(tx, event.supplierId))) {
      throw new DomainError("NOT_FOUND", "That supplier does not exist.");
    }
    const saved = await insertCashEvent(tx, event);
    const entry = await postEntry(tx, {
      eventType: "CASH_EVENT",
      sourceType: "cash_event",
      sourceId: saved.id,
      idempotencyKey: `cash_event:${saved.id}`,
      effectiveDate: saved.effectiveDate,
      actorId: saved.actorId,
      description: `${saved.kind.toLowerCase().replace(/_/g, " ")}: ${saved.description}`,
      lines: cashEventLines(saved),
    });
    await insertAuditEvent(tx, {
      actorId: saved.actorId,
      entity: "cash_event",
      entityId: saved.id,
      action: "CASH_EVENT_RECORDED",
      metadata: { kind: saved.kind, amountCents: saved.amountCents, entryId: entry.id },
    });
    return { event: saved, entry, replayed: false };
  }), "idempotencyKey");
}
