import { beforeEach, describe, expect, it } from "vitest";
import { autocommit } from "@/lib/server/tx";
import { ACCOUNT } from "@/lib/shared/chart-of-accounts";
import { accountBalances } from "@/app/(app)/admin/accounting/_data/ledger.engine";
import { customerPosition } from "@/app/(app)/admin/accounting/_data/subledger.engine";
import { approvePayment, recordDirectPayment, refundPrepaid, rejectPayment, submitClaim } from "@/app/(app)/admin/payments/_data/payments.engine";
import type { SubmitClaimInput } from "@/app/(app)/admin/payments/_data/payments.types";
import { recordSale } from "@/app/(app)/admin/sales/_data/sales.engine";
import { ACTOR, TEST_TODAY, createCustomer, db, freshDatabase } from "./helpers/db";
import { key, stockedShop } from "./helpers/shop";

// Phase 4: payment claims, verification, direct payments and prepaid refunds
// — A07, A09 (approval), A21, A15 (duplicate refund).

const ADMIN = "admin-actor";
let shop: Awaited<ReturnType<typeof stockedShop>>;
let customerId: string;

beforeEach(async () => {
  await freshDatabase();
  shop = await stockedShop();
  customerId = (await createCustomer("c@example.test", 100_00)).id;
});

function claim(overrides: Partial<SubmitClaimInput> = {}): SubmitClaimInput {
  return {
    idempotencyKey: key(),
    customerAccountId: customerId,
    submittedById: "customer-user",
    method: "EFT",
    amountCents: 100_00,
    reference: "TS-ABC123",
    claimedOn: TEST_TODAY,
    note: null,
    today: TEST_TODAY,
    ...overrides,
  };
}

async function balanceOf(code: number) {
  return (await accountBalances(autocommit(), TEST_TODAY)).find((row) => row.code === code)!.balanceCents;
}

describe("claims", () => {
  it("are PENDING, post nothing, and never change buying power (A07)", async () => {
    const before = await customerPosition(autocommit(), customerId);
    const { payment, possibleDuplicates } = await submitClaim(claim());
    expect(payment.status).toBe("PENDING");
    expect(possibleDuplicates).toEqual([]);
    expect(await db.journalEntry.count({ where: { eventType: "PAYMENT_VERIFIED" } })).toBe(0);
    expect(await customerPosition(autocommit(), customerId)).toEqual(before);
  });

  it("validate amount, date and account state; replay by key", async () => {
    await expect(submitClaim(claim({ amountCents: 0 }))).rejects.toThrow(/amount/);
    await expect(submitClaim(claim({ amountCents: 12.5 }))).rejects.toThrow(/amount/);
    await expect(submitClaim(claim({ claimedOn: "2026-12-16" }))).rejects.toThrow(/future/);
    await expect(submitClaim(claim({ idempotencyKey: "nope" }))).rejects.toThrow(/request id/);
    const input = claim();
    const first = await submitClaim(input);
    const again = await submitClaim(input);
    expect(again.replayed).toBe(true);
    expect(again.payment.id).toBe(first.payment.id);
    await expect(submitClaim({ ...input, amountCents: 50_00 })).rejects.toThrow(/already used/);
    expect(await db.payment.count()).toBe(1);
    await db.customerAccount.update({ where: { id: customerId }, data: { status: "DISABLED" } });
    await expect(submitClaim(claim())).rejects.toThrow(/disabled/);
  });

  it("flag a look-alike claim for review (A21)", async () => {
    await submitClaim(claim());
    const { possibleDuplicates } = await submitClaim(claim({ reference: "TS-ABC123 again" }));
    expect(possibleDuplicates).toHaveLength(1);
  });
});

describe("approval", () => {
  it("posts Dr funds / Cr 1100 then 2100 and flips to VERIFIED atomically; a second approval is a replay (A09)", async () => {
    await recordSale({ idempotencyKey: key(), actorId: ACTOR, channel: "SELF_SERVICE", customerAccountId: customerId, items: [{ productId: shop.cola.id, quantity: 1 }], quoteVersion: shop.quoteVersion, paidDirectMethod: null, effectiveDate: TEST_TODAY });
    const { payment } = await submitClaim(claim());
    const first = await approvePayment({ paymentId: payment.id, verifiedById: ADMIN, externalRef: "FNB-77", effectiveDate: TEST_TODAY });
    expect(first.payment).toMatchObject({ status: "VERIFIED", verifiedById: ADMIN, externalRef: "FNB-77" });
    expect(first.entry.lines.map((line) => `${line.code}:${line.debitCents}:${line.creditCents}`).sort()).toEqual(["1010:10000:0", "1100:0:2500", "2100:0:7500"]);
    expect(await customerPosition(autocommit(), customerId)).toMatchObject({ receivableCents: 0, prepaidCents: 75_00 });

    const again = await approvePayment({ paymentId: payment.id, verifiedById: ADMIN, externalRef: "FNB-77", effectiveDate: TEST_TODAY });
    expect(again.replayed).toBe(true);
    expect(again.entry.id).toBe(first.entry.id);
    expect(await db.journalEntry.count({ where: { eventType: "PAYMENT_VERIFIED" } })).toBe(1);
    expect(await balanceOf(ACCOUNT.BANK)).toBe(100_00);
  });

  it("parallel approvals of the same claim post exactly once", async () => {
    const { payment } = await submitClaim(claim());
    const results = await Promise.allSettled([
      approvePayment({ paymentId: payment.id, verifiedById: ADMIN, externalRef: "X1", effectiveDate: TEST_TODAY }),
      approvePayment({ paymentId: payment.id, verifiedById: ADMIN, externalRef: "X1", effectiveDate: TEST_TODAY }),
    ]);
    expect(results.filter((result) => result.status === "fulfilled").length).toBeGreaterThanOrEqual(1);
    expect(await db.journalEntry.count({ where: { eventType: "PAYMENT_VERIFIED" } })).toBe(1);
    expect(await customerPosition(autocommit(), customerId)).toMatchObject({ prepaidCents: 100_00 });
  });

  it("blocks a reused external reference (A21) and a decision on a rejected claim", async () => {
    const a = await submitClaim(claim());
    const b = await submitClaim(claim({ reference: "other" }));
    await approvePayment({ paymentId: a.payment.id, verifiedById: ADMIN, externalRef: "FNB-77", effectiveDate: TEST_TODAY });
    await expect(approvePayment({ paymentId: b.payment.id, verifiedById: ADMIN, externalRef: "FNB-77", effectiveDate: TEST_TODAY })).rejects.toThrow(/already verified/);
    expect((await db.payment.findUniqueOrThrow({ where: { id: b.payment.id } })).status).toBe("PENDING");

    await expect(rejectPayment({ paymentId: b.payment.id, verifiedById: ADMIN, reason: "" })).rejects.toThrow(/why/);
    const rejected = await rejectPayment({ paymentId: b.payment.id, verifiedById: ADMIN, reason: "No such deposit on the statement" });
    expect(rejected).toMatchObject({ status: "REJECTED", decisionReason: "No such deposit on the statement" });
    await expect(approvePayment({ paymentId: b.payment.id, verifiedById: ADMIN, externalRef: "FNB-78", effectiveDate: TEST_TODAY })).rejects.toThrow(/was rejected/);
    await expect(rejectPayment({ paymentId: a.payment.id, verifiedById: ADMIN, reason: "oops" })).rejects.toThrow(/already verified/);
    expect(await db.journalEntry.count({ where: { eventType: "PAYMENT_VERIFIED" } })).toBe(1);
    expect(await customerPosition(autocommit(), customerId)).toMatchObject({ prepaidCents: 100_00 });
  });
});

describe("direct payments and refunds", () => {
  it("records an already-verified cash payment in one step, idempotently", async () => {
    const input = { idempotencyKey: key(), customerAccountId: customerId, actorId: ADMIN, method: "CASH" as const, amountCents: 40_00, externalRef: null, note: "Handed over at the fridge", effectiveDate: TEST_TODAY };
    const first = await recordDirectPayment(input);
    expect(first.payment).toMatchObject({ status: "VERIFIED", verifiedById: ADMIN });
    const again = await recordDirectPayment(input);
    expect(again.replayed).toBe(true);
    expect(await db.journalEntry.count({ where: { eventType: "PAYMENT_VERIFIED" } })).toBe(1);
    expect(await balanceOf(ACCOUNT.CASH_BOX)).toBe(1000_00 - 280_00 + 40_00);
    expect(await customerPosition(autocommit(), customerId)).toMatchObject({ prepaidCents: 40_00 });
  });

  it("refunds unused prepaid credit, never below zero, and a duplicate refund is bounded (A15)", async () => {
    await recordDirectPayment({ idempotencyKey: key(), customerAccountId: customerId, actorId: ADMIN, method: "CASH", amountCents: 40_00, externalRef: null, note: null, effectiveDate: TEST_TODAY });
    await expect(
      refundPrepaid({ idempotencyKey: key(), customerAccountId: customerId, actorId: ADMIN, amountCents: 40_01, paidFrom: "CASH_BOX", reason: "Leaving", effectiveDate: TEST_TODAY }),
    ).rejects.toThrow(/Only 4000 cents/);
    const input = { idempotencyKey: key(), customerAccountId: customerId, actorId: ADMIN, amountCents: 30_00, paidFrom: "CASH_BOX" as const, reason: "Leaving the company", effectiveDate: TEST_TODAY };
    const first = await refundPrepaid(input);
    expect(first.entry.lines.map((line) => `${line.code}:${line.debitCents}:${line.creditCents}`).sort()).toEqual(["1000:0:3000", "2100:3000:0"]);
    const again = await refundPrepaid(input);
    expect(again.replayed).toBe(true);
    expect(await db.customerRefund.count()).toBe(1);
    expect(await customerPosition(autocommit(), customerId)).toMatchObject({ prepaidCents: 10_00 });
    await expect(
      refundPrepaid({ ...input, idempotencyKey: key() }),
    ).rejects.toThrow(/Only 1000 cents/);
    const results = await Promise.allSettled([
      refundPrepaid({ ...input, idempotencyKey: key(), amountCents: 10_00 }),
      refundPrepaid({ ...input, idempotencyKey: key(), amountCents: 10_00 }),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(await customerPosition(autocommit(), customerId)).toMatchObject({ prepaidCents: 0 });
  });
});
