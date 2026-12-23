import "server-only";
import { clientOf } from "@/lib/server/db";
import type { Tx } from "@/lib/server/tx";

export type OverviewCounts = {
  customers: number;
  pendingClaims: number;
  openRequests: number;
  draftCounts: number;
  /** Products on sale whose stock is at or below their warning level. */
  lowStock: number;
};

// Shop-wide counts for the admin overview (the service asserts ADMIN).
export async function countOverview(tx: Tx): Promise<OverviewCounts> {
  const client = clientOf(tx);
  const [customers, pendingClaims, openRequests, draftCounts, onSale] = await Promise.all([
    client.customerAccount.count(),
    client.payment.count({ where: { status: "PENDING" } }),
    client.correctionRequest.count({ where: { status: "OPEN" } }),
    client.stockCount.count({ where: { status: "DRAFT" } }),
    client.product.findMany({
      where: { active: true, archivedAt: null },
      select: { lowStockThreshold: true, position: { select: { quantity: true } } },
    }),
  ]);
  const lowStock = onSale.filter((product) => (product.position?.quantity ?? 0) <= product.lowStockThreshold).length;
  return { customers, pendingClaims, openRequests, draftCounts, lowStock };
}
