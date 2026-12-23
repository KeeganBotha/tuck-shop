import "server-only";
import { todayInAppTz } from "@/lib/server/dates";
import { DomainError } from "@/lib/server/domain-error";
import { verifyAdmin } from "@/lib/server/session";
import { autocommit, withSerializableTx } from "@/lib/server/tx";
import { ACCOUNT, CHART_OF_ACCOUNTS } from "@/lib/shared/chart-of-accounts";
import { findCustomersByIds } from "@/app/(app)/admin/opening/_data/opening.provider";
import type { ReverseEntryPayload } from "./accounting.schemas";
import { reverseEntry } from "./ledger.engine";
import { findEntryById, findEntrySequences, listEntries, type EntryListRow } from "./ledger.provider";
import type { PostedEntry } from "./ledger.types";

// The journal as the owner reads it, and the one correction made directly on
// it: a full reversal. Admin-only. Nothing here edits or deletes an entry.

const ACCOUNT_BY_CODE = new Map(CHART_OF_ACCOUNTS.map((account) => [account.code, account]));

export async function getJournal(limit: number): Promise<{ entries: EntryListRow[]; total: number }> {
  await verifyAdmin();
  return listEntries(autocommit(), limit);
}

export type EntryDetail = {
  id: string;
  sequence: number;
  effectiveDate: string;
  eventType: string;
  description: string;
  reason: string | null;
  /** The document behind the entry, when it has a screen of its own. */
  sourceHref: string | null;
  reversalOf: { id: string; sequence: number } | null;
  reversedBy: { id: string; sequence: number } | null;
  lines: {
    id: string;
    code: number;
    accountName: string;
    normalSide: "DEBIT" | "CREDIT";
    customerName: string | null;
    debitCents: number;
    creditCents: number;
  }[];
  totalCents: number;
  /** null = this entry can be reversed; otherwise why not, in words. */
  reversalBlockedBy: string | null;
};

/** Why an entry cannot be reversed from the journal, or null when it can. */
function reversalBlock(entry: PostedEntry): string | null {
  if (entry.reversedById) return "This entry has already been reversed.";
  if (entry.eventType === "REVERSAL") return "A reversal cannot be reversed. Record the original event again instead.";
  if (entry.eventType === "SUBLEDGER_OFFSET") return "This entry was posted automatically to keep a customer's balance in one place.";
  // Reversing the journal alone would leave the stock records saying something else.
  if (entry.lines.some((line) => line.code === ACCOUNT.INVENTORY)) {
    return "Stock moved with this entry. Correct it with a return on the sale, or a stock loss or count, so stock and the books stay in step.";
  }
  return null;
}

export async function getEntry(id: string): Promise<EntryDetail | null> {
  await verifyAdmin();
  const tx = autocommit();
  const entry = await findEntryById(tx, id);
  if (!entry) return null;
  const customerIds = [...new Set(entry.lines.map((line) => line.customerAccountId).filter((value): value is string => !!value))];
  const linked = [entry.reversalOfId, entry.reversedById].filter((value): value is string => !!value);
  const [customers, sequences] = await Promise.all([findCustomersByIds(tx, customerIds), findEntrySequences(tx, linked)]);
  const nameOf = new Map(customers.map((customer) => [customer.id, customer.displayName]));
  const link = (entryId: string | null) => (entryId ? { id: entryId, sequence: sequences.get(entryId) ?? 0 } : null);

  return {
    id: entry.id,
    sequence: entry.sequence,
    effectiveDate: entry.effectiveDate,
    eventType: entry.eventType,
    description: entry.description,
    reason: entry.reason,
    sourceHref: entry.sourceType === "sale" ? `/admin/sales/${entry.sourceId}` : null,
    reversalOf: link(entry.reversalOfId),
    reversedBy: link(entry.reversedById),
    lines: entry.lines
      .map((line) => ({
        id: line.id,
        code: line.code,
        accountName: ACCOUNT_BY_CODE.get(line.code as never)?.name ?? "Unknown account",
        normalSide: ACCOUNT_BY_CODE.get(line.code as never)?.normalSide ?? ("DEBIT" as const),
        customerName: line.customerAccountId ? (nameOf.get(line.customerAccountId) ?? null) : null,
        debitCents: line.debitCents,
        creditCents: line.creditCents,
      }))
      // Debits first, then by account code: the conventional way to read an entry.
      .sort((a, b) => Number(b.debitCents > 0) - Number(a.debitCents > 0) || a.code - b.code),
    totalCents: entry.lines.reduce((sum, line) => sum + line.debitCents, 0),
    reversalBlockedBy: reversalBlock(entry),
  };
}

/** A full reversal: a new entry with every side swapped, in the open period, with a reason (SPEC integrity). */
export async function reverseJournalEntry(input: ReverseEntryPayload): Promise<{ reversalId: string }> {
  const admin = await verifyAdmin();
  return withSerializableTx(async (tx) => {
    const entry = await findEntryById(tx, input.entryId);
    if (!entry) throw new DomainError("NOT_FOUND", "That journal entry does not exist.");
    const blocked = reversalBlock(entry);
    if (blocked) throw new DomainError("VALIDATION", blocked);
    const { reversal } = await reverseEntry(tx, {
      entryId: entry.id,
      actorId: admin.userId,
      reason: input.reason,
      effectiveDate: todayInAppTz(),
    });
    return { reversalId: reversal.id };
  });
}
