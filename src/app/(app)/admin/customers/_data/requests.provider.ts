import "server-only";
import { clientOf } from "@/lib/server/db";
import type { Tx } from "@/lib/server/tx";

// Correction requests (SPEC schema). Customers raise them from their history
// (their own sales and payments only); the owner resolves or declines them
// here. Resolving a request changes no money: the fix itself is a return, a
// reversal or a payment, done on its own screen.

export type CorrectionRequestDto = {
  id: string;
  customerAccountId: string;
  customerName: string;
  saleId: string | null;
  paymentId: string | null;
  message: string;
  status: "OPEN" | "RESOLVED" | "DECLINED";
  resolution: string | null;
  createdAt: Date;
};

const select = {
  id: true,
  customerAccountId: true,
  saleId: true,
  paymentId: true,
  message: true,
  status: true,
  resolution: true,
  createdAt: true,
  customerAccount: { select: { displayName: true } },
} as const;

type Row = Omit<CorrectionRequestDto, "customerName"> & { customerAccount: { displayName: string } };

function toDto({ customerAccount, ...row }: Row): CorrectionRequestDto {
  return { ...row, customerName: customerAccount.displayName };
}

export async function listRequests(tx: Tx, status: "OPEN" | "CLOSED", limit: number): Promise<{ requests: CorrectionRequestDto[]; total: number }> {
  const client = clientOf(tx);
  const where = status === "OPEN" ? { status: "OPEN" as const } : { status: { not: "OPEN" as const } };
  const [rows, total] = await Promise.all([
    client.correctionRequest.findMany({ where, select, orderBy: { createdAt: status === "OPEN" ? "asc" : "desc" }, take: limit }),
    client.correctionRequest.count({ where }),
  ]);
  return { requests: rows.map(toDto), total };
}

/** Row lock so a request is decided once. */
export async function lockRequest(tx: Tx, id: string): Promise<{ id: string; status: string } | null> {
  const rows = await clientOf(tx).$queryRaw<{ id: string; status: string }[]>`
    SELECT "id", "status"::text AS "status" FROM "correction_request" WHERE "id" = ${id} FOR UPDATE
  `;
  return rows[0] ?? null;
}

export async function decideRequest(
  tx: Tx,
  id: string,
  decision: { status: "RESOLVED" | "DECLINED"; resolution: string; resolvedById: string },
): Promise<void> {
  await clientOf(tx).correctionRequest.update({ where: { id }, data: decision, select: { id: true } });
}
