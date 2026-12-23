import "server-only";
import { clientOf } from "@/lib/server/db";
import type { Tx } from "@/lib/server/tx";

// The audit trail (SPEC rule 14): one row for every admin mutation, written
// in the SAME transaction as the mutation so neither exists without the
// other. Metadata is sanitised by construction: flat scalars only, chosen by
// the caller — never tokens, secrets or whole request bodies.

export type AuditMetadata = Record<string, string | number | boolean | null>;

export type AuditAction =
  | "CUSTOMER_INVITED"
  | "CUSTOMER_DISABLED"
  | "CUSTOMER_ENABLED"
  | "CREDIT_LIMIT_CHANGED"
  | "PAYMENT_APPROVED"
  | "PAYMENT_REJECTED"
  | "PAYMENT_RECORDED"
  | "PREPAID_REFUNDED"
  | "SALE_RETURNED"
  | "ENTRY_REVERSED"
  | "MANUAL_ADJUSTMENT"
  | "PERIOD_CLOSED"
  | "OPENING_BALANCES"
  | "PRODUCT_CREATED"
  | "PRODUCT_UPDATED"
  | "PRICE_CHANGED"
  | "PRODUCT_ARCHIVED"
  | "SUPPLIER_CREATED"
  | "SUPPLIER_UPDATED"
  | "STOCK_RECEIVED"
  | "STOCK_LOSS"
  | "OWNER_WITHDRAWAL"
  | "STOCK_COUNT_APPROVED"
  | "CASH_EVENT_RECORDED"
  | "SETTINGS_CHANGED"
  | "REQUEST_RESOLVED";

export type AuditInput = {
  actorId: string;
  entity: string;
  entityId: string;
  action: AuditAction;
  metadata?: AuditMetadata;
};

export async function insertAuditEvent(tx: Tx, input: AuditInput): Promise<void> {
  await clientOf(tx).auditEvent.create({
    data: {
      actorId: input.actorId,
      entity: input.entity,
      entityId: input.entityId,
      action: input.action,
      metadata: input.metadata ?? {},
    },
    select: { id: true },
  });
}

export type AuditEventDto = {
  id: string;
  actorId: string;
  entity: string;
  entityId: string;
  action: string;
  metadata: unknown;
  createdAt: Date;
};

/** The trail for one record, newest first, capped. */
export async function listAuditEvents(tx: Tx, entity: string, entityId: string, limit: number): Promise<AuditEventDto[]> {
  return clientOf(tx).auditEvent.findMany({
    where: { entity, entityId },
    select: { id: true, actorId: true, entity: true, entityId: true, action: true, metadata: true, createdAt: true },
    orderBy: { createdAt: "desc" },
    take: limit,
  });
}
