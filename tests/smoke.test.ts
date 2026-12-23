import { describe, expect, it } from "vitest";
import { db } from "@/lib/server/db";

// Phase 0 smoke test: the runner reaches the TEST database and the schema is
// migrated. Every later integration test builds on this exact wiring.
describe("test database", () => {
  it("answers a query", async () => {
    const rows = await db.$queryRaw<{ one: number }[]>`SELECT 1 AS one`;
    expect(rows[0]?.one).toBe(1);
  });

  it("is the migrated schema", async () => {
    const rows = await db.$queryRaw<{ count: bigint }[]>`
      SELECT count(*)::bigint AS count FROM "_prisma_migrations" WHERE finished_at IS NOT NULL
    `;
    expect(Number(rows[0]?.count)).toBeGreaterThan(0);
    expect(await db.user.count()).toBe(0);
  });
});
