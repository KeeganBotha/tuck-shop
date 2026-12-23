import { beforeEach, describe, expect, it } from "vitest";
import { autocommit } from "@/lib/server/tx";
import { fromIsoDate } from "@/lib/shared/dates";
import { customerPosition, normaliseCustomer } from "@/app/(app)/admin/accounting/_data/subledger.engine";
import { ACTOR, TEST_TODAY, createCustomer, db, freshDatabase } from "./helpers/db";
import { inTx, postCapital, postCustomerSale, postStockPurchase, postVerifiedPayment } from "./helpers/engine";

// Phase 2: the customer subledger against the real ledger — A05, A06, A07
// (nothing pending ever touches a balance) and normalisation.

const R = (rand: number) => rand * 100;

beforeEach(async () => {
  await freshDatabase();
});

describe("A05 — R10 prepaid + R25 sale", () => {
  it("applies prepaid first, puts the rest on the tab: P 0, A 15", async () => {
    const customer = await createCustomer("c@example.test", R(100));
    await postCapital(R(1000));
    await postStockPurchase(R(480));
    await postVerifiedPayment(customer.id, R(10));
    await postCustomerSale(customer.id, R(25), R(20));
    const position = await customerPosition(autocommit(), customer.id);
    expect(position).toMatchObject({ prepaidCents: 0, receivableCents: R(15), balanceCents: -R(15) });
    expect(position.buyingPowerCents).toBe(R(85));
  });

  it("rejects the whole sale when the tab would pass the limit, posting nothing", async () => {
    const customer = await createCustomer("c@example.test", R(20));
    await postCapital(R(1000));
    await postStockPurchase(R(480));
    await postVerifiedPayment(customer.id, R(10));
    const before = await db.journalEntry.count();
    await expect(postCustomerSale(customer.id, R(40), R(30))).rejects.toThrow(/past its limit/);
    expect(await db.journalEntry.count()).toBe(before);
    expect(await customerPosition(autocommit(), customer.id)).toMatchObject({ prepaidCents: R(10), receivableCents: 0 });
  });

  it("a prepaid-only account (limit 0) buys exactly up to its credit", async () => {
    const customer = await createCustomer("c@example.test", 0);
    await postCapital(R(1000));
    await postStockPurchase(R(480));
    await postVerifiedPayment(customer.id, R(25));
    await postCustomerSale(customer.id, R(25), R(20));
    expect(await customerPosition(autocommit(), customer.id)).toMatchObject({ prepaidCents: 0, receivableCents: 0, buyingPowerCents: 0 });
    await expect(postCustomerSale(customer.id, R(1), R(1))).rejects.toThrow(/prepaid only/);
  });
});

describe("A06 — A 25, deposit 100", () => {
  it("settles the debt first and holds the rest as prepaid; revenue unchanged", async () => {
    const customer = await createCustomer("c@example.test", R(100));
    await postCapital(R(1000));
    await postStockPurchase(R(480));
    await postCustomerSale(customer.id, R(25), R(20));
    expect(await customerPosition(autocommit(), customer.id)).toMatchObject({ receivableCents: R(25), prepaidCents: 0 });

    const revenueBefore = await db.journalLine.aggregate({ _sum: { creditCents: true }, where: { account: { code: 4000 } } });
    await postVerifiedPayment(customer.id, R(100));
    const revenueAfter = await db.journalLine.aggregate({ _sum: { creditCents: true }, where: { account: { code: 4000 } } });
    expect(revenueAfter._sum.creditCents).toBe(revenueBefore._sum.creditCents);
    expect(await customerPosition(autocommit(), customer.id)).toMatchObject({ receivableCents: 0, prepaidCents: R(75), balanceCents: R(75) });
  });
});

describe("A07 — pending or rejected claims", () => {
  it("never post a journal entry or change buying power", async () => {
    const customer = await createCustomer("c@example.test", 0);
    const before = await customerPosition(autocommit(), customer.id);
    await db.payment.create({
      data: { customerAccountId: customer.id, method: "EFT", amountCents: R(100), claimedOn: fromIsoDate(TEST_TODAY), submittedById: ACTOR, idempotencyKey: "claim-1" },
    });
    await db.payment.create({
      data: { customerAccountId: customer.id, method: "ZAPPER", amountCents: R(50), claimedOn: fromIsoDate(TEST_TODAY), submittedById: ACTOR, idempotencyKey: "claim-2", status: "REJECTED", decisionReason: "No such transaction", verifiedById: ACTOR, decidedAt: new Date() },
    });
    expect(await db.journalEntry.count()).toBe(0);
    expect(await customerPosition(autocommit(), customer.id)).toEqual(before);
    expect(before.buyingPowerCents).toBe(0);
  });
});

describe("normaliseCustomer", () => {
  it("is a no-op when A and P are already normal", async () => {
    const customer = await createCustomer("c@example.test", R(100));
    await postCapital(R(1000));
    await postStockPurchase(R(480));
    await postCustomerSale(customer.id, R(25), R(20));
    const offset = await inTx((tx) =>
      normaliseCustomer(tx, { customerAccountId: customer.id, actorId: ACTOR, effectiveDate: TEST_TODAY, triggerEntryId: "none" }),
    );
    expect(offset).toBeNull();
  });

  it("offsets Dr 2100 / Cr 1100 for the smaller side when both are positive", async () => {
    const customer = await createCustomer("c@example.test", R(100));
    await postCapital(R(1000));
    // Force the abnormal state directly: A 30 and P 50 at once.
    await db.journalEntry.create({
      data: {
        eventType: "OPENING", sourceType: "t", sourceId: "abnormal", idempotencyKey: "abnormal", effectiveDate: fromIsoDate(TEST_TODAY), actorId: ACTOR, description: "abnormal",
        periodId: (await db.period.findFirstOrThrow()).id,
        lines: {
          create: [
            { accountId: (await db.ledgerAccount.findUniqueOrThrow({ where: { code: 1100 } })).id, debitCents: R(30), customerAccountId: customer.id },
            { accountId: (await db.ledgerAccount.findUniqueOrThrow({ where: { code: 2100 } })).id, creditCents: R(50), customerAccountId: customer.id },
            { accountId: (await db.ledgerAccount.findUniqueOrThrow({ where: { code: 1000 } })).id, debitCents: R(20) },
          ],
        },
      },
    });
    expect(await customerPosition(autocommit(), customer.id)).toMatchObject({ receivableCents: R(30), prepaidCents: R(50) });
    const offset = await inTx((tx) =>
      normaliseCustomer(tx, { customerAccountId: customer.id, actorId: ACTOR, effectiveDate: TEST_TODAY, triggerEntryId: "trigger-1" }),
    );
    expect(offset?.lines.map((line) => `${line.code}:${line.debitCents}:${line.creditCents}`).sort()).toEqual([`1100:0:${R(30)}`, `2100:${R(30)}:0`]);
    expect(await customerPosition(autocommit(), customer.id)).toMatchObject({ receivableCents: 0, prepaidCents: R(20), balanceCents: R(20) });
    // Idempotent per trigger entry.
    const again = await inTx((tx) =>
      normaliseCustomer(tx, { customerAccountId: customer.id, actorId: ACTOR, effectiveDate: TEST_TODAY, triggerEntryId: "trigger-1" }),
    );
    expect(again).toBeNull();
  });
});
