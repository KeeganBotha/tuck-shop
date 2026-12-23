import "server-only";
import { clientOf } from "@/lib/server/db";
import type { Tx } from "@/lib/server/tx";
import { fromIsoDate, toIsoDate, type IsoDate } from "@/lib/shared/dates";

export type OpeningBalanceDto = { id: string; asOfDate: IsoDate; entryId: string; approvedById: string; createdAt: Date };

/** The singleton (A18): at most one row ever, id "opening". */
export async function findOpeningBalance(tx: Tx): Promise<OpeningBalanceDto | null> {
  const row = await clientOf(tx).openingBalance.findUnique({ where: { id: "opening" } });
  return row ? { ...row, asOfDate: toIsoDate(row.asOfDate) } : null;
}

export async function insertOpeningBalance(tx: Tx, data: { asOfDate: IsoDate; entryId: string; approvedById: string }): Promise<OpeningBalanceDto> {
  const row = await clientOf(tx).openingBalance.create({
    data: { id: "opening", asOfDate: fromIsoDate(data.asOfDate), entryId: data.entryId, approvedById: data.approvedById },
  });
  return { ...row, asOfDate: toIsoDate(row.asOfDate) };
}

export async function countJournalEntries(tx: Tx): Promise<number> {
  return clientOf(tx).journalEntry.count();
}

export async function findCustomersByIds(tx: Tx, ids: string[]): Promise<{ id: string; displayName: string }[]> {
  return clientOf(tx).customerAccount.findMany({ where: { id: { in: ids } }, select: { id: true, displayName: true } });
}
