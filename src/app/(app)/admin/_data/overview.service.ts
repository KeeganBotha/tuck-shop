import "server-only";
import { verifyAdmin } from "@/lib/server/session";
import { autocommit } from "@/lib/server/tx";
import { countOverview, type OverviewCounts } from "./overview.provider";

export async function getOverviewCounts(): Promise<OverviewCounts> {
  await verifyAdmin();
  return countOverview(autocommit());
}
