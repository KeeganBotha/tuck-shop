import "server-only";
import { insertAuditEvent } from "@/app/(app)/admin/_data/audit.provider";
import { DomainError } from "@/lib/server/domain-error";
import type { Tx } from "@/lib/server/tx";
import { CONTROL_ACCOUNT_CODES, CUSTOMER_CONTROL_CODES } from "@/lib/shared/chart-of-accounts";
import { ISO_DATE_PATTERN, monthBoundsOf, type IsoDate } from "@/lib/shared/dates";
import { isCents } from "@/lib/shared/money";
import {
  countOpenPeriodsBefore,
  findAccountsByCode,
  findEntryById,
  findEntryByKey,
  findLatestClosedPeriodEnd,
  findPeriodById,
  findPeriodContaining,
  insertEntry,
  insertPeriod,
  listAccounts,
  markPeriodClosed,
  sumLinesByAccount,
} from "./ledger.provider";
import type {
  AccountBalance,
  PeriodDto,
  PostEntryInput,
  PostLine,
  PostedEntry,
} from "./ledger.types";
import { normaliseCustomer } from "./subledger.engine";

// The ledger engine (SPEC "Integrity & corrections"): ONE posting function,
// reversal, period close, manual adjustment. Engine modules take `(tx,
// actorId, …)` and are called only by public services that have already run
// `verifySession()` and the role check — never by actions (SPEC "Routes &
// screens"). The `.engine.ts` suffix marks that contract; `*.service.ts`
// remains the session-verified public layer.

/** Pure: the engine's own balance check, before the database's deferred one. */
export function validateLines(lines: PostLine[]): void {
  if (lines.length < 2) {
    throw new DomainError("VALIDATION", "A journal entry needs at least two lines.");
  }
  let debits = 0;
  let credits = 0;
  for (const line of lines) {
    const debit = line.debitCents ?? 0;
    const credit = line.creditCents ?? 0;
    if (!isCents(debit) || !isCents(credit) || debit < 0 || credit < 0) {
      throw new DomainError("VALIDATION", `Line on ${line.code}: amounts must be whole non-negative cents.`);
    }
    const oneSided = (debit > 0 && credit === 0) || (credit > 0 && debit === 0);
    if (!oneSided) {
      throw new DomainError("VALIDATION", `Line on ${line.code}: exactly one of debit or credit must be positive.`);
    }
    const isCustomerControl = CUSTOMER_CONTROL_CODES.includes(line.code);
    if (isCustomerControl && !line.customerAccountId) {
      throw new DomainError("VALIDATION", `Line on ${line.code} must name the customer.`);
    }
    if (!isCustomerControl && line.customerAccountId) {
      throw new DomainError("VALIDATION", `Line on ${line.code} must not name a customer.`);
    }
    debits += debit;
    credits += credit;
  }
  if (debits !== credits) {
    throw new DomainError("VALIDATION", `Entry is unbalanced: debits ${debits} ≠ credits ${credits}.`);
  }
}

function assertIsoDate(date: string): void {
  if (!ISO_DATE_PATTERN.test(date)) {
    throw new DomainError("VALIDATION", `Invalid effective date "${date}"; expected YYYY-MM-DD.`);
  }
}

/** A stable fingerprint of what an entry posts, for idempotent retries. */
function fingerprint(lines: { code: number; debitCents?: number | null; creditCents?: number | null; customerAccountId?: string | null }[]): string {
  return lines
    .map((line) => `${line.code}:${line.debitCents ?? 0}:${line.creditCents ?? 0}:${line.customerAccountId ?? ""}`)
    .sort()
    .join("|");
}

/**
 * Find the period for a date, creating the calendar-month period when it
 * does not exist yet — unless that month ends on or before the latest CLOSED
 * period, which would reopen history through the back door (A17).
 */
export async function ensureOpenPeriodFor(tx: Tx, date: IsoDate): Promise<PeriodDto> {
  const existing = await findPeriodContaining(tx, date);
  if (existing) {
    if (existing.status === "CLOSED") {
      throw new DomainError(
        "PERIOD_CLOSED",
        `${existing.startDate} to ${existing.endDate} is closed. Post the correction in the open period instead.`,
      );
    }
    return existing;
  }
  const { startDate, endDate } = monthBoundsOf(date);
  const latestClosedEnd = await findLatestClosedPeriodEnd(tx);
  if (latestClosedEnd && endDate <= latestClosedEnd) {
    throw new DomainError("PERIOD_CLOSED", `${startDate} to ${endDate} lies before the last closed period.`);
  }
  return insertPeriod(tx, startDate, endDate);
}

/**
 * THE posting function. Clients never submit journal lines; engine callers
 * build them from the posting matrix. Same idempotency key + same lines
 * returns the original entry; same key + different lines is a conflict.
 */
export async function postEntry(tx: Tx, input: PostEntryInput): Promise<PostedEntry> {
  validateLines(input.lines);
  assertIsoDate(input.effectiveDate);
  if (!input.description.trim()) {
    throw new DomainError("VALIDATION", "A journal entry needs a description.");
  }

  const existing = await findEntryByKey(tx, input.idempotencyKey);
  if (existing) {
    if (fingerprint(existing.lines) !== fingerprint(input.lines)) {
      throw new DomainError("IDEMPOTENCY_CONFLICT", "This request was already recorded with different amounts.");
    }
    return existing;
  }

  const codes = [...new Set(input.lines.map((line) => line.code))];
  const accounts = await findAccountsByCode(tx, codes);
  const accountByCode = new Map(accounts.map((account) => [account.code, account]));
  for (const code of codes) {
    const account = accountByCode.get(code);
    if (!account) throw new DomainError("UNKNOWN_ACCOUNT", `No ledger account with code ${code}.`);
    if (!account.active) throw new DomainError("INACTIVE_ACCOUNT", `Account ${code} ${account.name} is inactive.`);
  }

  const period = await ensureOpenPeriodFor(tx, input.effectiveDate);

  return insertEntry(tx, {
    eventType: input.eventType,
    sourceType: input.sourceType,
    sourceId: input.sourceId,
    idempotencyKey: input.idempotencyKey,
    effectiveDate: input.effectiveDate,
    actorId: input.actorId,
    description: input.description,
    reason: input.reason ?? null,
    reversalOfId: input.reversalOfId ?? null,
    periodId: period.id,
    lines: input.lines.map((line) => ({
      accountId: accountByCode.get(line.code)!.id,
      debitCents: line.debitCents ?? 0,
      creditCents: line.creditCents ?? 0,
      customerAccountId: line.customerAccountId ?? null,
      memo: line.memo ?? null,
    })),
  });
}

/** The entry a document posted earlier, for idempotent replays of that document. */
export async function findPostedEntry(tx: Tx, idempotencyKey: string): Promise<PostedEntry> {
  const entry = await findEntryByKey(tx, idempotencyKey);
  if (!entry) throw new Error(`journal entry ${idempotencyKey} is missing`);
  return entry;
}

export type ReverseEntryInput = {
  entryId: string;
  actorId: string;
  reason: string;
  /** The reversal posts on this date (today, in the open period), never backdated. */
  effectiveDate: IsoDate;
};

export type ReversalResult = {
  reversal: PostedEntry;
  /** Subledger offsets posted in the same transaction to keep A/P normalised. */
  offsets: PostedEntry[];
};

/**
 * A full reversal: a NEW entry with every side swapped, linked by
 * `reversalOfId` (one per original — the unique constraint blocks a second).
 * Reason required. Posts in the open period; the original is untouched (A14, A17).
 */
export async function reverseEntry(tx: Tx, input: ReverseEntryInput): Promise<ReversalResult> {
  if (!input.reason.trim()) {
    throw new DomainError("REASON_REQUIRED", "A reversal needs a reason.");
  }
  const original = await findEntryById(tx, input.entryId);
  if (!original) throw new DomainError("NOT_FOUND", "That journal entry does not exist.");
  if (original.reversedById) {
    throw new DomainError("ALREADY_REVERSED", "That entry has already been reversed.");
  }
  if (original.eventType === "REVERSAL") {
    throw new DomainError("VALIDATION", "A reversal cannot itself be reversed; post the original again instead.");
  }

  const reversal = await postEntry(tx, {
    eventType: "REVERSAL",
    sourceType: "journal_entry",
    sourceId: original.id,
    idempotencyKey: `reversal:${original.id}`,
    effectiveDate: input.effectiveDate,
    actorId: input.actorId,
    description: `Reversal of #${original.sequence}: ${original.description}`,
    reason: input.reason,
    reversalOfId: original.id,
    lines: original.lines.map((line) => ({
      code: line.code,
      debitCents: line.creditCents,
      creditCents: line.debitCents,
      customerAccountId: line.customerAccountId ?? undefined,
      memo: line.memo ?? undefined,
    })),
  });

  const customers = [...new Set(original.lines.map((line) => line.customerAccountId).filter((id): id is string => !!id))];
  const offsets: PostedEntry[] = [];
  for (const customerAccountId of customers) {
    const offset = await normaliseCustomer(tx, {
      customerAccountId,
      actorId: input.actorId,
      effectiveDate: input.effectiveDate,
      triggerEntryId: reversal.id,
    });
    if (offset) offsets.push(offset);
  }
  await insertAuditEvent(tx, {
    actorId: input.actorId,
    entity: "journal_entry",
    entityId: original.id,
    action: "ENTRY_REVERSED",
    metadata: { reversalEntryId: reversal.id, originalSequence: original.sequence },
  });
  return { reversal, offsets };
}

export type ManualAdjustmentInput = {
  actorId: string;
  idempotencyKey: string;
  effectiveDate: IsoDate;
  description: string;
  reason: string;
  lines: PostLine[];
};

/** Admin-only, reason required, balanced, and NEVER on a control account. */
export async function manualAdjustment(tx: Tx, input: ManualAdjustmentInput): Promise<PostedEntry> {
  if (!input.reason.trim()) {
    throw new DomainError("REASON_REQUIRED", "A manual adjustment needs a reason.");
  }
  const control = input.lines.find((line) => CONTROL_ACCOUNT_CODES.includes(line.code));
  if (control) {
    throw new DomainError(
      "CONTROL_ACCOUNT",
      `Account ${control.code} is a control account: only sales, payments, returns and stock events may post to it.`,
    );
  }
  const replay = (await findEntryByKey(tx, input.idempotencyKey)) !== null;
  const entry = await postEntry(tx, {
    eventType: "MANUAL_ADJUSTMENT",
    sourceType: "manual_adjustment",
    sourceId: input.idempotencyKey,
    idempotencyKey: input.idempotencyKey,
    effectiveDate: input.effectiveDate,
    actorId: input.actorId,
    description: input.description,
    reason: input.reason,
    lines: input.lines,
  });
  // A retried request returns the original entry and adds no second audit row.
  if (!replay) {
    await insertAuditEvent(tx, {
      actorId: input.actorId,
      entity: "journal_entry",
      entityId: entry.id,
      action: "MANUAL_ADJUSTMENT",
      metadata: { sequence: entry.sequence, lineCount: entry.lines.length },
    });
  }
  return entry;
}

/**
 * Close a period: it must be OPEN and every earlier period must already be
 * CLOSED (months close in order). No closing entries are posted — the
 * balance sheet shows unclosed current earnings (SPEC reports).
 */
export async function closePeriod(tx: Tx, input: { periodId: string; actorId: string }): Promise<PeriodDto> {
  const period = await findPeriodById(tx, input.periodId);
  if (!period) throw new DomainError("NOT_FOUND", "That period does not exist.");
  if (period.status === "CLOSED") {
    throw new DomainError("ALREADY_CLOSED", `${period.startDate} to ${period.endDate} is already closed.`);
  }
  const earlierOpen = await countOpenPeriodsBefore(tx, period.startDate);
  if (earlierOpen > 0) {
    throw new DomainError("PERIOD_ORDER", "Close earlier periods first.");
  }
  const closed = await markPeriodClosed(tx, period.id, input.actorId);
  await insertAuditEvent(tx, {
    actorId: input.actorId,
    entity: "period",
    entityId: period.id,
    action: "PERIOD_CLOSED",
    metadata: { startDate: period.startDate, endDate: period.endDate },
  });
  return closed;
}

/** Trial-balance rows as of a date: every account, including zero balances. */
export async function accountBalances(tx: Tx, asOf: IsoDate): Promise<AccountBalance[]> {
  assertIsoDate(asOf);
  const [accounts, sums] = await Promise.all([listAccounts(tx), sumLinesByAccount(tx, asOf)]);
  const sumsById = new Map(sums.map((sum) => [sum.accountId, sum]));
  return accounts.map((account) => {
    const sum = sumsById.get(account.id) ?? { debitCents: 0, creditCents: 0 };
    const balanceCents =
      account.normalSide === "DEBIT"
        ? sum.debitCents - sum.creditCents
        : sum.creditCents - sum.debitCents;
    return { ...account, debitCents: sum.debitCents, creditCents: sum.creditCents, balanceCents };
  });
}

export type AccountingEquation = {
  assetsCents: number;
  liabilitiesCents: number;
  /** Capital + retained earnings − drawings + current earnings. */
  equityCents: number;
  currentEarningsCents: number;
  totalDebitsCents: number;
  totalCreditsCents: number;
};

/** Pure: A = L + E from trial-balance rows, with unclosed earnings folded into E. */
export function accountingEquation(rows: AccountBalance[]): AccountingEquation {
  const sum = (type: string) =>
    rows.filter((row) => row.type === type).reduce((total, row) => total + row.balanceCents, 0);
  const currentEarningsCents = sum("REVENUE") - sum("CONTRA_REVENUE") - sum("EXPENSE");
  return {
    assetsCents: sum("ASSET") - sum("CONTRA_ASSET"),
    liabilitiesCents: sum("LIABILITY"),
    equityCents: sum("EQUITY") - sum("CONTRA_EQUITY") + currentEarningsCents,
    currentEarningsCents,
    totalDebitsCents: rows.reduce((total, row) => total + row.debitCents, 0),
    totalCreditsCents: rows.reduce((total, row) => total + row.creditCents, 0),
  };
}
