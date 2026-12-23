import "server-only";
import { clientOf } from "@/lib/server/db";
import type { Tx } from "@/lib/server/tx";

// Shop-wide counts for the admin overview (the service asserts ADMIN).
export async function countOverview(tx: Tx): Promise<{ customers: number; pendingClaims: number }> {
  const client = clientOf(tx);
  const [customers, pendingClaims] = await Promise.all([
    client.customerAccount.count(),
    client.payment.count({ where: { status: "PENDING" } }),
  ]);
  return { customers, pendingClaims };
}
