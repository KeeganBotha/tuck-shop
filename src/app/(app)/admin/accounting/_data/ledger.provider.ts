import "server-only";
import { clientOf } from "@/lib/server/db";
import type { Tx } from "@/lib/server/tx";
import { fromIsoDate, toIsoDate, type IsoDate } from "@/lib/shared/dates";
import type { AccountDto, PeriodDto, PostedEntry } from "./ledger.types";

// The ledger's database access (PATTERNS §1). The ledger is shop-wide, so
// there is no per-user scope here (SPEC Exception E1): the public services
// that call the engine assert `role === "ADMIN"` or resolve the customer's
// own account first. Every function takes the transaction handle first.

const entrySelect = {
  id: true,
  sequence: true,
  eventType: true,
  sourceType: true,
  sourceId: true,
  idempotencyKey: true,
  effectiveDate: true,
  actorId: true,
  description: true,
  reason: true,
  reversalOfId: true,
  reversedBy: { select: { id: true } },
  periodId: true,
  lines: {
    select: {
      id: true,
      accountId: true,
      account: { select: { code: true } },
      debitCents: true,
      creditCents: true,
      customerAccountId: true,
      memo: true,
    },
    orderBy: { id: "asc" as const },
  },
} as const;

type EntryRow = {
  id: string;
  sequence: number;
  eventType: string;
  sourceType: string;
  sourceId: string;
  idempotencyKey: string;
  effectiveDate: Date;
  actorId: string;
  description: string;
  reason: string | null;
  reversalOfId: string | null;
  reversedBy: { id: string } | null;
  periodId: string;
  lines: {
    id: string;
    accountId: string;
    account: { code: number };
    debitCents: number;
    creditCents: number;
    customerAccountId: string | null;
    memo: string | null;
  }[];
};

function toEntryDto(row: EntryRow): PostedEntry {
  return {
    id: row.id,
    sequence: row.sequence,
    eventType: row.eventType,
    sourceType: row.sourceType,
    sourceId: row.sourceId,
    idempotencyKey: row.idempotencyKey,
    effectiveDate: toIsoDate(row.effectiveDate),
    actorId: row.actorId,
    description: row.description,
    reason: row.reason,
    reversalOfId: row.reversalOfId,
    reversedById: row.reversedBy?.id ?? null,
    periodId: row.periodId,
    lines: row.lines.map((line) => ({
      id: line.id,
      accountId: line.accountId,
      code: line.account.code,
      debitCents: line.debitCents,
      creditCents: line.creditCents,
      customerAccountId: line.customerAccountId,
      memo: line.memo,
    })),
  };
}

const periodSelect = {
  id: true,
  startDate: true,
  endDate: true,
  status: true,
  closedAt: true,
  closedBy: true,
} as const;

type PeriodRow = {
  id: string;
  startDate: Date;
  endDate: Date;
  status: "OPEN" | "CLOSED";
  closedAt: Date | null;
  closedBy: string | null;
};

function toPeriodDto(row: PeriodRow): PeriodDto {
  return {
    id: row.id,
    startDate: toIsoDate(row.startDate),
    endDate: toIsoDate(row.endDate),
    status: row.status,
    closedAt: row.closedAt,
    closedBy: row.closedBy,
  };
}

const accountSelect = {
  id: true,
  code: true,
  name: true,
  type: true,
  normalSide: true,
  isControl: true,
  active: true,
} as const;

// ——— accounts ———

export async function findAccountsByCode(tx: Tx, codes: number[]): Promise<AccountDto[]> {
  return clientOf(tx).ledgerAccount.findMany({
    where: { code: { in: codes } },
    select: accountSelect,
  });
}

export async function listAccounts(tx: Tx): Promise<AccountDto[]> {
  return clientOf(tx).ledgerAccount.findMany({
    select: accountSelect,
    orderBy: { code: "asc" },
  });
}

// ——— periods ———

export async function findPeriodContaining(tx: Tx, date: IsoDate): Promise<PeriodDto | null> {
  const day = fromIsoDate(date);
  const row = await clientOf(tx).period.findFirst({
    where: { startDate: { lte: day }, endDate: { gte: day } },
    select: periodSelect,
  });
  return row ? toPeriodDto(row) : null;
}

export async function findPeriodById(tx: Tx, id: string): Promise<PeriodDto | null> {
  const row = await clientOf(tx).period.findUnique({ where: { id }, select: periodSelect });
  return row ? toPeriodDto(row) : null;
}

export async function listPeriods(tx: Tx): Promise<PeriodDto[]> {
  const rows = await clientOf(tx).period.findMany({
    select: periodSelect,
    orderBy: { startDate: "asc" },
  });
  return rows.map(toPeriodDto);
}

/** End date of the latest CLOSED period, or null when nothing is closed yet. */
export async function findLatestClosedPeriodEnd(tx: Tx): Promise<IsoDate | null> {
  const row = await clientOf(tx).period.findFirst({
    where: { status: "CLOSED" },
    orderBy: { endDate: "desc" },
    select: { endDate: true },
  });
  return row ? toIsoDate(row.endDate) : null;
}

export async function countOpenPeriodsBefore(tx: Tx, startDate: IsoDate): Promise<number> {
  return clientOf(tx).period.count({
    where: { status: "OPEN", startDate: { lt: fromIsoDate(startDate) } },
  });
}

export async function insertPeriod(tx: Tx, startDate: IsoDate, endDate: IsoDate): Promise<PeriodDto> {
  const row = await clientOf(tx).period.create({
    data: { startDate: fromIsoDate(startDate), endDate: fromIsoDate(endDate) },
    select: periodSelect,
  });
  return toPeriodDto(row);
}

export async function markPeriodClosed(tx: Tx, id: string, actorId: string): Promise<PeriodDto> {
  const row = await clientOf(tx).period.update({
    where: { id },
    data: { status: "CLOSED", closedAt: new Date(), closedBy: actorId },
    select: periodSelect,
  });
  return toPeriodDto(row);
}

// ——— entries ———

export async function findEntryByKey(tx: Tx, idempotencyKey: string): Promise<PostedEntry | null> {
  const row = await clientOf(tx).journalEntry.findUnique({
    where: { idempotencyKey },
    select: entrySelect,
  });
  return row ? toEntryDto(row) : null;
}

export async function findEntryById(tx: Tx, id: string): Promise<PostedEntry | null> {
  const row = await clientOf(tx).journalEntry.findUnique({ where: { id }, select: entrySelect });
  return row ? toEntryDto(row) : null;
}

export type InsertEntryData = {
  eventType: string;
  sourceType: string;
  sourceId: string;
  idempotencyKey: string;
  effectiveDate: IsoDate;
  actorId: string;
  description: string;
  reason: string | null;
  reversalOfId: string | null;
  periodId: string;
  lines: {
    accountId: string;
    debitCents: number;
    creditCents: number;
    customerAccountId: string | null;
    memo: string | null;
  }[];
};

/** Header + lines in ONE statement; the deferred balance trigger checks at commit. */
export async function insertEntry(tx: Tx, data: InsertEntryData): Promise<PostedEntry> {
  const row = await clientOf(tx).journalEntry.create({
    data: {
      eventType: data.eventType,
      sourceType: data.sourceType,
      sourceId: data.sourceId,
      idempotencyKey: data.idempotencyKey,
      effectiveDate: fromIsoDate(data.effectiveDate),
      actorId: data.actorId,
      description: data.description,
      reason: data.reason,
      reversalOfId: data.reversalOfId,
      periodId: data.periodId,
      lines: { create: data.lines },
    },
    select: entrySelect,
  });
  return toEntryDto(row);
}

// ——— balances ———

export type AccountSums = { accountId: string; debitCents: number; creditCents: number };

/** Column totals per account for entries effective on or before `asOf`. */
export async function sumLinesByAccount(tx: Tx, asOf: IsoDate): Promise<AccountSums[]> {
  const groups = await clientOf(tx).journalLine.groupBy({
    by: ["accountId"],
    where: { entry: { effectiveDate: { lte: fromIsoDate(asOf) } } },
    _sum: { debitCents: true, creditCents: true },
  });
  return groups.map((group) => ({
    accountId: group.accountId,
    debitCents: group._sum.debitCents ?? 0,
    creditCents: group._sum.creditCents ?? 0,
  }));
}

/** The journal entry posted for each source document, keyed by source id. For "view entry" links. */
export async function findEntryIdsBySource(tx: Tx, sourceType: string, sourceIds: string[]): Promise<Map<string, string>> {
  if (sourceIds.length === 0) return new Map();
  const rows = await clientOf(tx).journalEntry.findMany({
    where: { sourceType, sourceId: { in: sourceIds }, eventType: { not: "REVERSAL" } },
    select: { id: true, sourceId: true },
    orderBy: { sequence: "asc" },
  });
  const byId = new Map<string, string>();
  for (const row of rows) if (!byId.has(row.sourceId)) byId.set(row.sourceId, row.id);
  return byId;
}

export type EntryListRow = {
  id: string;
  sequence: number;
  effectiveDate: IsoDate;
  eventType: string;
  description: string;
  /** Σ debits (= Σ credits). */
  totalCents: number;
  reversed: boolean;
};

/** The general journal, newest first, capped. */
export async function listEntries(tx: Tx, limit: number): Promise<{ entries: EntryListRow[]; total: number }> {
  const client = clientOf(tx);
  const [rows, total] = await Promise.all([
    client.journalEntry.findMany({
      select: {
        id: true,
        sequence: true,
        effectiveDate: true,
        eventType: true,
        description: true,
        reversedBy: { select: { id: true } },
        lines: { select: { debitCents: true } },
      },
      orderBy: { sequence: "desc" },
      take: limit,
    }),
    client.journalEntry.count(),
  ]);
  return {
    total,
    entries: rows.map((row) => ({
      id: row.id,
      sequence: row.sequence,
      effectiveDate: toIsoDate(row.effectiveDate),
      eventType: row.eventType,
      description: row.description,
      totalCents: row.lines.reduce((sum, line) => sum + line.debitCents, 0),
      reversed: row.reversedBy !== null,
    })),
  };
}

export async function findEntrySequences(tx: Tx, ids: string[]): Promise<Map<string, number>> {
  if (ids.length === 0) return new Map();
  const rows = await clientOf(tx).journalEntry.findMany({ where: { id: { in: ids } }, select: { id: true, sequence: true } });
  return new Map(rows.map((row) => [row.id, row.sequence]));
}
