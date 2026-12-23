import "server-only";
import { todayInAppTz } from "@/lib/server/dates";
import { DomainError } from "@/lib/server/domain-error";
import { verifyAdmin } from "@/lib/server/session";
import { autocommit } from "@/lib/server/tx";
import type { IsoDate } from "@/lib/shared/dates";
import { findEntryIdsBySource } from "@/app/(app)/admin/accounting/_data/ledger.provider";
import { listSuppliers } from "@/app/(app)/admin/suppliers/_data/suppliers.provider";
import { recordCashEvent as recordCashEventInEngine } from "./money.engine";
import { listCashEvents } from "./money.provider";
import type { CashEventPayload } from "./money.schemas";
import type { CashEventDto } from "./money.types";

// Money that moves without a sale (SPEC posting matrix): owner capital and
// drawings, expenses, supplier payments, Zapper settlements, transfers.
// Admin-only; the engine checks each kind's rules, posts and audits.

export type CashEventRow = CashEventDto & { entryId: string | null };

export async function getCashEvents(limit: number): Promise<{ events: CashEventRow[]; total: number }> {
  await verifyAdmin();
  const tx = autocommit();
  const { events, total } = await listCashEvents(tx, limit);
  const entries = await findEntryIdsBySource(tx, "cash_event", events.map((event) => event.id));
  return { total, events: events.map((event) => ({ ...event, entryId: entries.get(event.id) ?? null })) };
}

export async function getCashEventFormData(): Promise<{ suppliers: { id: string; name: string }[]; today: IsoDate }> {
  await verifyAdmin();
  const suppliers = await listSuppliers(autocommit());
  return { suppliers: suppliers.map(({ id, name }) => ({ id, name })), today: todayInAppTz() };
}

export async function recordCashEvent(input: CashEventPayload): Promise<{ eventId: string; entryId: string }> {
  const admin = await verifyAdmin();
  if (input.date > todayInAppTz()) throw new DomainError("VALIDATION", "The date cannot be in the future.");
  const { event, entry } = await recordCashEventInEngine({
    idempotencyKey: input.requestId,
    actorId: admin.userId,
    kind: input.kind,
    amountCents: input.amount,
    feeCents: input.fee,
    fromSource: input.fromSource,
    toSource: input.toSource,
    expenseCode: input.expenseCode,
    supplierId: input.supplierId,
    description: input.description,
    effectiveDate: input.date,
  });
  return { eventId: event.id, entryId: entry.id };
}
