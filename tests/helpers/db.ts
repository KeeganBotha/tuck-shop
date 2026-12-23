// Test-only database helpers (Exception E4: tests may import db directly).
// The suite runs against TEST_DATABASE_URL (vitest.config.mts); every test
// file resets the schema's app tables and reseeds the base data.
import { db } from "@/lib/server/db";
import { seedAll } from "../../prisma/seed.mts";
import { CHART_OF_ACCOUNTS } from "@/lib/shared/chart-of-accounts";
import { fromIsoDate, type IsoDate } from "@/lib/shared/dates";

export { db };

export const TEST_TODAY: IsoDate = "2026-12-15";
export const ACTOR = "test-actor";

/** TRUNCATE every app table (immutability triggers do not fire on TRUNCATE). */
export async function resetDatabase(): Promise<void> {
  const rows = await db.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
  `;
  const tables = rows.map((row) => `"${row.tablename}"`).join(", ");
  await db.$executeRawUnsafe(`TRUNCATE ${tables} RESTART IDENTITY CASCADE`);
}

export type Base = {
  periodId: string;
  /** ledger account id by code */
  account: (code: number) => string;
};

/** Reset + seed; returns the ids tests post against. */
export async function freshDatabase(today: IsoDate = TEST_TODAY): Promise<Base> {
  await resetDatabase();
  const { period } = await seedAll(db, today);
  const accounts = await db.ledgerAccount.findMany({ select: { id: true, code: true } });
  const byCode = new Map(accounts.map((row) => [row.code, row.id]));
  if (byCode.size !== CHART_OF_ACCOUNTS.length) throw new Error("chart of accounts not seeded");
  return {
    periodId: period.id,
    account: (code) => {
      const id = byCode.get(code);
      if (!id) throw new Error(`no ledger account with code ${code}`);
      return id;
    },
  };
}

export async function createCustomer(email = "customer@example.test", creditLimitCents = 0) {
  return db.customerAccount.create({
    data: { email, displayName: "Test Customer", creditLimitCents },
  });
}

export async function createPeriod(startDate: IsoDate, endDate: IsoDate, status: "OPEN" | "CLOSED") {
  return db.period.create({
    data: {
      startDate: fromIsoDate(startDate),
      endDate: fromIsoDate(endDate),
      status,
      closedAt: status === "CLOSED" ? new Date() : null,
      closedBy: status === "CLOSED" ? ACTOR : null,
    },
  });
}

export type LineInput = {
  accountId: string;
  debitCents?: number;
  creditCents?: number;
  customerAccountId?: string;
};

let entryCounter = 0;

/**
 * Insert a journal entry with its lines in ONE statement (one implicit
 * transaction), so the deferred balance trigger fires at its commit.
 */
export async function insertEntry(
  base: Base,
  lines: LineInput[],
  overrides: { effectiveDate?: IsoDate; periodId?: string; eventType?: string } = {},
) {
  entryCounter += 1;
  const key = `test-${Date.now()}-${entryCounter}`;
  return db.journalEntry.create({
    data: {
      eventType: overrides.eventType ?? "TEST",
      sourceType: "test",
      sourceId: key,
      idempotencyKey: key,
      effectiveDate: fromIsoDate(overrides.effectiveDate ?? TEST_TODAY),
      actorId: ACTOR,
      description: "test entry",
      periodId: overrides.periodId ?? base.periodId,
      lines: {
        create: lines.map((line) => ({
          accountId: line.accountId,
          debitCents: line.debitCents ?? 0,
          creditCents: line.creditCents ?? 0,
          customerAccountId: line.customerAccountId ?? null,
        })),
      },
    },
    include: { lines: true },
  });
}

export async function createProduct(sku = "TEST-SKU", priceCents: number | null = 2500) {
  return db.product.create({
    data: { sku, name: "Test product", size: "1 unit", category: "SNACKS", priceCents, active: priceCents !== null },
  });
}
