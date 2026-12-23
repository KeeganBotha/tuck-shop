import { beforeEach, describe, expect, it } from "vitest";
import { DomainError } from "@/lib/server/domain-error";
import { autocommit } from "@/lib/server/tx";
import { ACCOUNT } from "@/lib/shared/chart-of-accounts";
import {
  accountBalances,
  accountingEquation,
  closePeriod,
  manualAdjustment,
  postEntry,
  reverseEntry,
  validateLines,
} from "@/app/(app)/admin/accounting/_data/ledger.engine";
import { customerPosition } from "@/app/(app)/admin/accounting/_data/subledger.engine";
import { ACTOR, TEST_TODAY, createCustomer, createPeriod, db, freshDatabase, type Base } from "./helpers/db";
import { inTx, nextKey, postCapital, postCustomerSale, postStockPurchase, postVerifiedPayment } from "./helpers/engine";

// Phase 2 (SPEC build plan): the ledger engine. A04, A06 (ledger side), A14,
// A17 (engine half), A23, plus postEntry validation, idempotency, manual
// adjustment guards and period close.

let base: Base;

beforeEach(async () => {
  base = await freshDatabase();
});

const R = (rand: number) => rand * 100;

async function balanceOf(code: number) {
  const rows = await accountBalances(autocommit(), TEST_TODAY);
  return rows.find((row) => row.code === code)!.balanceCents;
}

describe("A04 — reference fixture through the engine", () => {
  it("capital 1000 → stock 480 cash → tab sale 25 (cost 20) → collect 100 ⇒ A 1080 = L 75 + E 1005", async () => {
    const customer = await createCustomer("thabo@example.test", R(100));
    await postCapital(R(1000));
    await postStockPurchase(R(480));
    await postCustomerSale(customer.id, R(25), R(20));
    await postVerifiedPayment(customer.id, R(100));

    expect(await balanceOf(ACCOUNT.CASH_BOX)).toBe(R(620));
    expect(await balanceOf(ACCOUNT.INVENTORY)).toBe(R(460));
    expect(await balanceOf(ACCOUNT.ACCOUNTS_RECEIVABLE)).toBe(0);
    expect(await balanceOf(ACCOUNT.CUSTOMER_PREPAYMENTS)).toBe(R(75));
    expect(await balanceOf(ACCOUNT.SALES_REVENUE)).toBe(R(25));
    expect(await balanceOf(ACCOUNT.COST_OF_GOODS_SOLD)).toBe(R(20));

    const equation = accountingEquation(await accountBalances(autocommit(), TEST_TODAY));
    expect(equation).toMatchObject({
      assetsCents: R(1080),
      liabilitiesCents: R(75),
      equityCents: R(1005),
      currentEarningsCents: R(5),
    });
    expect(equation.assetsCents).toBe(equation.liabilitiesCents + equation.equityCents);
    expect(equation.totalDebitsCents).toBe(equation.totalCreditsCents);

    const position = await customerPosition(autocommit(), customer.id);
    expect(position).toMatchObject({ receivableCents: 0, prepaidCents: R(75), balanceCents: R(75) });
    expect(position.buyingPowerCents).toBe(R(75) + R(100));
  });

  it("is dated: balances as of yesterday exclude today's postings", async () => {
    await postCapital(R(1000));
    const rows = await accountBalances(autocommit(), "2026-12-14");
    expect(rows.find((row) => row.code === ACCOUNT.CASH_BOX)!.balanceCents).toBe(0);
  });
});

describe("postEntry", () => {
  it("rejects bad lines before touching the database", () => {
    expect(() => validateLines([])).toThrow(DomainError);
    expect(() => validateLines([{ code: 1000, debitCents: 100 }])).toThrow(/at least two/);
    expect(() =>
      validateLines([
        { code: 1000, debitCents: 100 },
        { code: 3000, creditCents: 90 },
      ]),
    ).toThrow(/unbalanced/);
    expect(() =>
      validateLines([
        { code: 1000, debitCents: 100, creditCents: 100 },
        { code: 3000, creditCents: 0 },
      ]),
    ).toThrow(/exactly one/);
    expect(() =>
      validateLines([
        { code: 1000, debitCents: 10.5 },
        { code: 3000, creditCents: 10.5 },
      ]),
    ).toThrow(/whole/);
    expect(() =>
      validateLines([
        { code: 1100, debitCents: 100 },
        { code: 4000, creditCents: 100 },
      ]),
    ).toThrow(/name the customer/);
    expect(() =>
      validateLines([
        { code: 1000, debitCents: 100, customerAccountId: "x" },
        { code: 4000, creditCents: 100 },
      ]),
    ).toThrow(/must not name/);
  });

  it("rejects unknown accounts and bad dates, posting nothing", async () => {
    await expect(
      inTx((tx) =>
        postEntry(tx, {
          eventType: "CASH_EVENT", sourceType: "t", sourceId: "1", idempotencyKey: "u1", effectiveDate: TEST_TODAY, actorId: ACTOR, description: "x",
          lines: [{ code: 9999, debitCents: 100 }, { code: 3000, creditCents: 100 }],
        }),
      ),
    ).rejects.toThrow(/No ledger account with code 9999/);
    await expect(
      inTx((tx) =>
        postEntry(tx, {
          eventType: "CASH_EVENT", sourceType: "t", sourceId: "2", idempotencyKey: "u2", effectiveDate: "15/12/2026", actorId: ACTOR, description: "x",
          lines: [{ code: 1000, debitCents: 100 }, { code: 3000, creditCents: 100 }],
        }),
      ),
    ).rejects.toThrow(/Invalid effective date/);
    expect(await db.journalEntry.count()).toBe(0);
  });

  it("is idempotent on the key: same lines return the original, different lines conflict", async () => {
    const input = {
      eventType: "CASH_EVENT" as const, sourceType: "t", sourceId: "idem", idempotencyKey: "idem-key", effectiveDate: TEST_TODAY, actorId: ACTOR, description: "once",
      lines: [{ code: 1000, debitCents: 100 }, { code: 3000, creditCents: 100 }],
    };
    const first = await inTx((tx) => postEntry(tx, input));
    const again = await inTx((tx) => postEntry(tx, input));
    expect(again.id).toBe(first.id);
    expect(await db.journalEntry.count()).toBe(1);
    await expect(
      inTx((tx) => postEntry(tx, { ...input, lines: [{ code: 1000, debitCents: 200 }, { code: 3000, creditCents: 200 }] })),
    ).rejects.toThrow(/already recorded with different amounts/);
    expect(await db.journalEntry.count()).toBe(1);
  });

  it("creates the month's period on first use, but never one before the last closed period", async () => {
    const entry = await postCapital(R(10), "2027-01-05");
    const period = await db.period.findUniqueOrThrow({ where: { id: entry.periodId } });
    expect(period.status).toBe("OPEN");
    expect(period.startDate.toISOString().slice(0, 10)).toBe("2027-01-01");

    await inTx((tx) => closePeriod(tx, { periodId: base.periodId, actorId: ACTOR })); // Dec 2026
    await expect(postCapital(R(10), "2026-10-05")).rejects.toThrow(/before the last closed period/);
    expect(await db.period.count()).toBe(2);
  });
});

describe("A17 (engine half) — closed periods", () => {
  it("refuses to post into a closed month and posts the correction in the open one, linked", async () => {
    const november = await createPeriod("2026-11-01", "2026-11-30", "OPEN");
    const original = await postCapital(R(10), "2026-11-20");
    expect(original.periodId).toBe(november.id);
    await inTx((tx) => closePeriod(tx, { periodId: november.id, actorId: ACTOR }));

    await expect(postCapital(R(10), "2026-11-21")).rejects.toThrow(/is closed/);

    const { reversal } = await inTx((tx) =>
      reverseEntry(tx, { entryId: original.id, actorId: ACTOR, reason: "Entered twice", effectiveDate: TEST_TODAY }),
    );
    expect(reversal.periodId).toBe(base.periodId);
    expect(reversal.reversalOfId).toBe(original.id);
    expect(reversal.effectiveDate).toBe(TEST_TODAY);
    const stored = await db.journalEntry.findUniqueOrThrow({ where: { id: original.id }, include: { reversedBy: true } });
    expect(stored.reversedBy?.id).toBe(reversal.id);
    expect(await db.journalEntry.count()).toBe(2);
  });

  it("closes periods in order and refuses a second close", async () => {
    await createPeriod("2026-11-01", "2026-11-30", "OPEN");
    await expect(inTx((tx) => closePeriod(tx, { periodId: base.periodId, actorId: ACTOR }))).rejects.toThrow(
      /Close earlier periods first/,
    );
    const november = await db.period.findFirstOrThrow({ where: { startDate: new Date("2026-11-01T00:00:00Z") } });
    const closed = await inTx((tx) => closePeriod(tx, { periodId: november.id, actorId: ACTOR }));
    expect(closed).toMatchObject({ status: "CLOSED", closedBy: ACTOR });
    await expect(inTx((tx) => closePeriod(tx, { periodId: november.id, actorId: ACTOR }))).rejects.toThrow(
      /already closed/,
    );
    await expect(inTx((tx) => closePeriod(tx, { periodId: base.periodId, actorId: ACTOR }))).resolves.toMatchObject({
      status: "CLOSED",
    });
  });
});

describe("A14 — reversal after a subsequent payment", () => {
  it("swaps every line, links to the original, normalises A/P, deletes nothing", async () => {
    const customer = await createCustomer("lerato@example.test", R(100));
    await postCapital(R(1000));
    await postStockPurchase(R(480));
    const sale = await postCustomerSale(customer.id, R(25), R(20));
    await postVerifiedPayment(customer.id, R(100));
    expect(await customerPosition(autocommit(), customer.id)).toMatchObject({ receivableCents: 0, prepaidCents: R(75) });

    const before = await db.journalEntry.count();
    const { reversal, offsets } = await inTx((tx) =>
      reverseEntry(tx, { entryId: sale.id, actorId: ACTOR, reason: "Wrong customer tapped", effectiveDate: TEST_TODAY }),
    );

    expect(reversal.reversalOfId).toBe(sale.id);
    expect(reversal.reason).toBe("Wrong customer tapped");
    const swapped = reversal.lines.map((line) => `${line.code}:${line.debitCents}:${line.creditCents}`).sort();
    expect(swapped).toEqual([`1100:0:${R(25)}`, `1200:${R(20)}:0`, `4000:${R(25)}:0`, `5000:0:${R(20)}`]);

    // The sale was paid, so reversing it would leave A = −25: the offset
    // turns that into prepaid credit instead (Dr 1100 25 / Cr 2100 25).
    expect(offsets).toHaveLength(1);
    expect(offsets[0]!.eventType).toBe("SUBLEDGER_OFFSET");
    const position = await customerPosition(autocommit(), customer.id);
    expect(position).toMatchObject({ receivableCents: 0, prepaidCents: R(100), balanceCents: R(100) });

    expect(await db.journalEntry.count()).toBe(before + 2);
    expect(await balanceOf(ACCOUNT.SALES_REVENUE)).toBe(0);
    expect(await balanceOf(ACCOUNT.INVENTORY)).toBe(R(480));
    const equation = accountingEquation(await accountBalances(autocommit(), TEST_TODAY));
    expect(equation.assetsCents).toBe(equation.liabilitiesCents + equation.equityCents);
  });

  it("blocks a second reversal, a reversal of a reversal, and a reversal without a reason", async () => {
    const entry = await postCapital(R(10));
    await expect(
      inTx((tx) => reverseEntry(tx, { entryId: entry.id, actorId: ACTOR, reason: "", effectiveDate: TEST_TODAY })),
    ).rejects.toThrow(/needs a reason/);
    const { reversal } = await inTx((tx) =>
      reverseEntry(tx, { entryId: entry.id, actorId: ACTOR, reason: "dup", effectiveDate: TEST_TODAY }),
    );
    await expect(
      inTx((tx) => reverseEntry(tx, { entryId: entry.id, actorId: ACTOR, reason: "again", effectiveDate: TEST_TODAY })),
    ).rejects.toThrow(/already been reversed/);
    await expect(
      inTx((tx) => reverseEntry(tx, { entryId: reversal.id, actorId: ACTOR, reason: "undo", effectiveDate: TEST_TODAY })),
    ).rejects.toThrow(/cannot itself be reversed/);
    await expect(
      inTx((tx) => reverseEntry(tx, { entryId: "missing", actorId: ACTOR, reason: "x", effectiveDate: TEST_TODAY })),
    ).rejects.toThrow(/does not exist/);
    expect(await db.journalEntry.count()).toBe(2);
  });
});

describe("manual adjustment", () => {
  const lines = [
    { code: ACCOUNT.OPERATING_EXPENSES, debitCents: R(15) },
    { code: ACCOUNT.CASH_BOX, creditCents: R(15) },
  ];

  it("needs a reason and never touches a control account", async () => {
    await expect(
      inTx((tx) => manualAdjustment(tx, { actorId: ACTOR, idempotencyKey: nextKey("adj"), effectiveDate: TEST_TODAY, description: "Fix", reason: " ", lines })),
    ).rejects.toThrow(/needs a reason/);
    for (const code of [ACCOUNT.ACCOUNTS_RECEIVABLE, ACCOUNT.INVENTORY, ACCOUNT.CUSTOMER_PREPAYMENTS]) {
      await expect(
        inTx((tx) =>
          manualAdjustment(tx, {
            actorId: ACTOR, idempotencyKey: nextKey("adj"), effectiveDate: TEST_TODAY, description: "Fix", reason: "typo",
            lines: [{ code, debitCents: 100, customerAccountId: "c" }, { code: ACCOUNT.CASH_BOX, creditCents: 100 }],
          }),
        ),
      ).rejects.toThrow(/control account/);
    }
    expect(await db.journalEntry.count()).toBe(0);
  });

  it("posts a balanced, reasoned adjustment with the MANUAL_ADJUSTMENT event type", async () => {
    const entry = await inTx((tx) =>
      manualAdjustment(tx, { actorId: ACTOR, idempotencyKey: "adj-ok", effectiveDate: TEST_TODAY, description: "Bank charge missed", reason: "Statement line 14", lines }),
    );
    expect(entry).toMatchObject({ eventType: "MANUAL_ADJUSTMENT", reason: "Statement line 14" });
    expect(await balanceOf(ACCOUNT.OPERATING_EXPENSES)).toBe(R(15));
  });
});

describe("A23 — prepaid and indebted customers are reported separately", () => {
  it("shows 2100 as a liability and 1100 as an asset, never netted", async () => {
    const prepaid = await createCustomer("prepaid@example.test", 0);
    const debtor = await createCustomer("debtor@example.test", R(50));
    await postCapital(R(1000));
    await postStockPurchase(R(480));
    await postVerifiedPayment(prepaid.id, R(40));
    await postCustomerSale(debtor.id, R(25), R(20));

    expect(await balanceOf(ACCOUNT.ACCOUNTS_RECEIVABLE)).toBe(R(25));
    expect(await balanceOf(ACCOUNT.CUSTOMER_PREPAYMENTS)).toBe(R(40));
    const equation = accountingEquation(await accountBalances(autocommit(), TEST_TODAY));
    expect(equation.liabilitiesCents).toBe(R(40));
    expect(equation.assetsCents).toBe(R(1000) + R(40) - R(480) + R(25) + R(460)); // cash 560 + AR 25 + inventory 460
    expect(equation.assetsCents).toBe(equation.liabilitiesCents + equation.equityCents);

    expect(await customerPosition(autocommit(), prepaid.id)).toMatchObject({ balanceCents: R(40), receivableCents: 0 });
    expect(await customerPosition(autocommit(), debtor.id)).toMatchObject({ balanceCents: -R(25), prepaidCents: 0 });
  });
});
