import "server-only";
import { verifyAdmin } from "@/lib/server/session";
import { autocommit } from "@/lib/server/tx";
import { countOverview } from "./overview.provider";

export async function getOverviewCounts(): Promise<{ customers: number; pendingClaims: number }> {
  await verifyAdmin();
  return countOverview(autocommit());
}
