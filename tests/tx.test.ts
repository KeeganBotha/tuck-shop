import { beforeEach, describe, expect, it } from "vitest";
import { ACCOUNT } from "@/lib/shared/chart-of-accounts";
import { fromIsoDate } from "@/lib/shared/dates";
import { clientOf } from "@/lib/server/db";
import { isSerializationFailure, withSerializableTx } from "@/lib/server/tx";
import { ACTOR, TEST_TODAY, db, freshDatabase, type Base } from "./helpers/db";

// withSerializableTx is the only place $transaction runs. Prove it commits,
// rolls back on a thrown error, and surfaces a deferred-trigger failure at
// commit with nothing persisted (the shape A03 relies on in phase 4).

let base: Base;

beforeEach(async () => {
  base = await freshDatabase();
});

function entryData(key: string, debit: number, credit: number) {
  return {
    eventType: "TEST",
    sourceType: "test",
    sourceId: key,
    idempotencyKey: key,
    effectiveDate: fromIsoDate(TEST_TODAY),
    actorId: ACTOR,
    description: "tx test",
    periodId: base.periodId,
    lines: {
      create: [
        { accountId: base.account(ACCOUNT.CASH_BOX), debitCents: debit },
        { accountId: base.account(ACCOUNT.OWNER_CAPITAL), creditCents: credit },
      ],
    },
  };
}

describe("withSerializableTx", () => {
  it("commits work done through the opaque handle", async () => {
    const id = await withSerializableTx(async (tx) => {
      const entry = await clientOf(tx).journalEntry.create({ data: entryData("ok", 100, 100) });
      return entry.id;
    });
    expect(await db.journalEntry.count({ where: { id } })).toBe(1);
  });

  it("rolls everything back when the callback throws", async () => {
    await expect(
      withSerializableTx(async (tx) => {
        await clientOf(tx).journalEntry.create({ data: entryData("rb", 100, 100) });
        throw new Error("midway failure");
      }),
    ).rejects.toThrow("midway failure");
    expect(await db.journalEntry.count()).toBe(0);
    expect(await db.journalLine.count()).toBe(0);
  });

  it("surfaces a deferred balance failure at commit and persists nothing", async () => {
    await expect(
      withSerializableTx(async (tx) => {
        // Header first, lines later in the same transaction: legal until commit.
        const client = clientOf(tx);
        const entry = await client.journalEntry.create({
          data: { ...entryData("deferred", 100, 100), lines: undefined },
        });
        await client.journalLine.create({
          data: { entryId: entry.id, accountId: base.account(ACCOUNT.CASH_BOX), debitCents: 100 },
        });
        await client.journalLine.create({
          data: { entryId: entry.id, accountId: base.account(ACCOUNT.OWNER_CAPITAL), creditCents: 90 },
        });
        return entry.id;
      }),
    ).rejects.toThrow(/unbalanced/);
    expect(await db.journalEntry.count()).toBe(0);
    expect(await db.journalLine.count()).toBe(0);
  });

  it("recognises serialization failures by code", () => {
    expect(isSerializationFailure(new Error("nope"))).toBe(false);
    expect(isSerializationFailure({ code: "P2034" })).toBe(false); // must be a Prisma error instance
  });
});
