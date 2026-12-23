import "server-only";
import { clientOf } from "@/lib/server/db";
import type { Tx } from "@/lib/server/tx";
import { fromIsoDate, toIsoDate } from "@/lib/shared/dates";
import type { CashEventDto } from "./money.types";

const select = {
  id: true,
  kind: true,
  amountCents: true,
  feeCents: true,
  fromSource: true,
  toSource: true,
  expenseCode: true,
  supplierId: true,
  description: true,
  effectiveDate: true,
  actorId: true,
  idempotencyKey: true,
} as const;

type Row = Omit<CashEventDto, "effectiveDate" | "kind"> & { effectiveDate: Date; kind: string };

function toDto(row: Row): CashEventDto {
  return { ...row, kind: row.kind as CashEventDto["kind"], effectiveDate: toIsoDate(row.effectiveDate) };
}

export async function findCashEventByKey(tx: Tx, idempotencyKey: string): Promise<CashEventDto | null> {
  const row = await clientOf(tx).cashEvent.findUnique({ where: { idempotencyKey }, select });
  return row ? toDto(row) : null;
}

export async function insertCashEvent(tx: Tx, data: Omit<CashEventDto, "id">): Promise<CashEventDto> {
  const row = await clientOf(tx).cashEvent.create({
    data: { ...data, effectiveDate: fromIsoDate(data.effectiveDate) },
    select,
  });
  return toDto(row);
}

export async function supplierExists(tx: Tx, id: string): Promise<boolean> {
  return (await clientOf(tx).supplier.count({ where: { id } })) === 1;
}

export async function listCashEvents(tx: Tx, limit: number): Promise<{ events: CashEventDto[]; total: number }> {
  const client = clientOf(tx);
  const [rows, total] = await Promise.all([
    client.cashEvent.findMany({ select, orderBy: [{ effectiveDate: "desc" }, { id: "desc" }], take: limit }),
    client.cashEvent.count(),
  ]);
  return { events: rows.map(toDto), total };
}
