import { beforeEach, describe, expect, it, vi } from "vitest";
import { withSerializableTx } from "@/lib/server/tx";
import { ACCOUNT } from "@/lib/shared/chart-of-accounts";
import { closePeriod, manualAdjustment, reverseEntry } from "@/app/(app)/admin/accounting/_data/ledger.engine";
import * as customersActions from "@/app/(app)/admin/customers/actions";
import * as paymentsActions from "@/app/(app)/admin/payments/actions";
import * as customerActions from "@/app/(app)/(customer)/actions";
import { recordReturn } from "@/app/(app)/admin/sales/_data/returns.engine";
import { config } from "@/lib/server/config";
import { TEST_TODAY, db, freshDatabase } from "./helpers/db";
import { postCapital } from "./helpers/engine";
import { createSignedUpCustomer, signInAs } from "./helpers/session";
import { key, stockedShop } from "./helpers/shop";

// Phase 5: the owner's customer administration (invite, limit, disable) and
// the audit trail (SPEC rule 14) for every admin mutation that exists so far.

vi.mock("@/lib/server/auth", async () => {
  const { currentSession } = await import("./helpers/session");
  return { auth: { api: { getSession: async () => currentSession() } } };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

let admin: Awaited<ReturnType<typeof createSignedUpCustomer>>;

const audits = () => db.auditEvent.findMany({ orderBy: { createdAt: "asc" } });

beforeEach(async () => {
  await freshDatabase();
  admin = await createSignedUpCustomer(config.OWNER_EMAIL, 0, "ADMIN");
  signInAs(admin.user);
});

describe("inviting a customer", () => {
  it("creates an ACTIVE account at credit limit 0 with a normalised email", async () => {
    const result = await customersActions.inviteCustomer({ email: "  Thabo@Example.Test ", displayName: " Thabo " });
    expect(result.ok).toBe(true);
    const account = await db.customerAccount.findUniqueOrThrow({ where: { email: "thabo@example.test" } });
    expect(account).toMatchObject({ displayName: "Thabo", creditLimitCents: 0, status: "ACTIVE", userId: null });
    if (result.ok) expect(result.data).toMatchObject({ hasSignedIn: false, email: "thabo@example.test" });
  });

  it("writes one audit row that does not contain the email address", async () => {
    await customersActions.inviteCustomer({ email: "thabo@example.test", displayName: "Thabo" });
    const rows = await audits();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ actorId: admin.user.id, entity: "customer_account", action: "CUSTOMER_INVITED" });
    expect(JSON.stringify(rows[0])).not.toContain("thabo@example.test");
  });

  it("rejects a second invite of the same address, in any casing", async () => {
    await customersActions.inviteCustomer({ email: "thabo@example.test", displayName: "Thabo" });
    const again = await customersActions.inviteCustomer({ email: "THABO@example.test", displayName: "Thabo again" });
    expect(again).toEqual({ ok: false, message: "That email address already has an account." });
    expect(await db.customerAccount.count({ where: { email: "thabo@example.test" } })).toBe(1);
    expect(await audits()).toHaveLength(1);
  });

  it("returns field errors for a bad email or an empty name, and rejects unknown keys", async () => {
    const bad = await customersActions.inviteCustomer({ email: "not-an-email", displayName: "" });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(Object.keys(bad.fieldErrors ?? {}).sort()).toEqual(["displayName", "email"]);

    const smuggled = await customersActions.inviteCustomer({ email: "x@example.test", displayName: "X", creditLimitCents: 999_00 });
    expect(smuggled.ok).toBe(false);
    expect(await db.customerAccount.count({ where: { email: "x@example.test" } })).toBe(0);
  });
});

describe("credit limit", () => {
  it("changes the limit, takes rand text or cents, and audits from/to", async () => {
    const customer = await createSignedUpCustomer("c@example.test");
    expect((await customersActions.setCreditLimit({ customerAccountId: customer.account.id, creditLimit: "150.00" })).ok).toBe(true);
    expect((await db.customerAccount.findUniqueOrThrow({ where: { id: customer.account.id } })).creditLimitCents).toBe(150_00);

    expect((await customersActions.setCreditLimit({ customerAccountId: customer.account.id, creditLimit: "0" })).ok).toBe(true);
    expect((await db.customerAccount.findUniqueOrThrow({ where: { id: customer.account.id } })).creditLimitCents).toBe(0);

    const rows = await audits();
    expect(rows.map((row) => [row.action, row.metadata])).toEqual([
      ["CREDIT_LIMIT_CHANGED", { fromCents: 0, toCents: 150_00 }],
      ["CREDIT_LIMIT_CHANGED", { fromCents: 150_00, toCents: 0 }],
    ]);
  });

  it("writes no audit row when the limit does not change", async () => {
    const customer = await createSignedUpCustomer("c@example.test", 50_00);
    expect((await customersActions.setCreditLimit({ customerAccountId: customer.account.id, creditLimit: 50_00 })).ok).toBe(true);
    expect(await audits()).toHaveLength(0);
  });

  it("rejects a negative limit, a limit over R100 000 and an unknown customer", async () => {
    const customer = await createSignedUpCustomer("c@example.test");
    expect((await customersActions.setCreditLimit({ customerAccountId: customer.account.id, creditLimit: -1 })).ok).toBe(false);
    expect((await customersActions.setCreditLimit({ customerAccountId: customer.account.id, creditLimit: "100000.01" })).ok).toBe(false);
    expect(await customersActions.setCreditLimit({ customerAccountId: key(), creditLimit: 1 })).toEqual({
      ok: false,
      message: "That customer does not exist.",
    });
  });

  it("takes effect on the next purchase", async () => {
    const shop = await stockedShop();
    const customer = await createSignedUpCustomer("c@example.test");
    const buy = () => customerActions.recordPurchase({ requestId: key(), quoteVersion: shop.quoteVersion, items: [{ productId: shop.cola.id, quantity: 1 }] });

    signInAs(customer.user);
    expect((await buy()).ok).toBe(false); // limit 0, no prepaid credit

    signInAs(admin.user);
    await customersActions.setCreditLimit({ customerAccountId: customer.account.id, creditLimit: 25_00 });
    signInAs(customer.user);
    expect((await buy()).ok).toBe(true);
    expect((await buy()).ok).toBe(false); // the tab is now full
  });
});

describe("disabling a customer", () => {
  it("ends every session they have, keeps their records, and audits it", async () => {
    const customer = await createSignedUpCustomer("c@example.test");
    const now = new Date();
    for (const token of ["t1", "t2"]) {
      await db.session.create({
        data: { id: token, token, userId: customer.user.id, expiresAt: new Date(now.getTime() + 86_400_000), createdAt: now, updatedAt: now },
      });
    }
    await db.session.create({
      data: { id: "owner", token: "owner", userId: admin.user.id, expiresAt: new Date(now.getTime() + 86_400_000), createdAt: now, updatedAt: now },
    });

    const result = await customersActions.setCustomerStatus({ customerAccountId: customer.account.id, status: "DISABLED" });
    expect(result.ok).toBe(true);
    expect((await db.customerAccount.findUniqueOrThrow({ where: { id: customer.account.id } })).status).toBe("DISABLED");
    expect(await db.session.count({ where: { userId: customer.user.id } })).toBe(0);
    expect(await db.session.count({ where: { userId: admin.user.id } })).toBe(1);
    expect(await db.user.count({ where: { id: customer.user.id } })).toBe(1);
    expect((await audits()).map((row) => [row.action, row.metadata])).toEqual([["CUSTOMER_DISABLED", { sessionsEnded: 2 }]]);
  });

  it("can be undone, and repeating either change does nothing", async () => {
    const customer = await createSignedUpCustomer("c@example.test");
    const set = (status: string) => customersActions.setCustomerStatus({ customerAccountId: customer.account.id, status });
    await set("DISABLED");
    await set("DISABLED");
    await set("ACTIVE");
    await set("ACTIVE");
    expect((await audits()).map((row) => row.action)).toEqual(["CUSTOMER_DISABLED", "CUSTOMER_ENABLED"]);
    expect((await set("DELETED")).ok).toBe(false);
  });

  it("refuses to disable the owner's own account", async () => {
    const result = await customersActions.setCustomerStatus({ customerAccountId: admin.account.id, status: "DISABLED" });
    expect(result).toEqual({ ok: false, message: "The owner's own account cannot be disabled." });
    expect((await db.customerAccount.findUniqueOrThrow({ where: { id: admin.account.id } })).status).toBe("ACTIVE");
  });
});

describe("audit trail for money and ledger mutations (rule 14)", () => {
  it("payment approve, reject, direct record and prepaid refund each write one row; replays write none", async () => {
    const customer = await createSignedUpCustomer("c@example.test");
    await postCapital(1000_00);
    const claim = (amount: number) => ({ requestId: key(), method: "EFT", amount, reference: null, paidOn: TEST_TODAY, note: null });

    signInAs(customer.user);
    const first = await customerActions.submitPaymentClaim(claim(100_00));
    const second = await customerActions.submitPaymentClaim(claim(40_00));
    if (!first.ok || !second.ok) throw new Error("fixture claims failed");
    expect(await audits()).toHaveLength(0); // a customer's claim is not an admin mutation

    signInAs(admin.user);
    const approve = { paymentId: first.data.claimId, externalRef: "BANK-1" };
    expect((await paymentsActions.approvePayment(approve)).ok).toBe(true);
    expect((await paymentsActions.approvePayment(approve)).ok).toBe(true); // replay
    const reject = { paymentId: second.data.claimId, reason: "Not on the statement" };
    expect((await paymentsActions.rejectPayment(reject)).ok).toBe(true);
    expect((await paymentsActions.rejectPayment(reject)).ok).toBe(true); // replay
    const direct = { requestId: key(), customerAccountId: customer.account.id, method: "CASH", amount: 20_00, externalRef: null, note: null };
    expect((await paymentsActions.recordPayment(direct)).ok).toBe(true);
    expect((await paymentsActions.recordPayment(direct)).ok).toBe(true); // replay
    const refund = { requestId: key(), customerAccountId: customer.account.id, amount: 30_00, paidFrom: "CASH_BOX", reason: "Leaving the office" };
    expect((await paymentsActions.refundPrepaid(refund)).ok).toBe(true);
    expect((await paymentsActions.refundPrepaid(refund)).ok).toBe(true); // replay

    const rows = await audits();
    expect(rows.map((row) => row.action)).toEqual(["PAYMENT_APPROVED", "PAYMENT_REJECTED", "PAYMENT_RECORDED", "PREPAID_REFUNDED"]);
    expect(rows.every((row) => row.actorId === admin.user.id)).toBe(true);
    expect(rows[0]!.metadata).toMatchObject({ amountCents: 100_00, method: "EFT" });
    // The metadata points at a real journal entry.
    const entryId = (rows[0]!.metadata as { entryId: string }).entryId;
    expect(await db.journalEntry.count({ where: { id: entryId } })).toBe(1);
  });

  it("a refused mutation writes no audit row", async () => {
    const customer = await createSignedUpCustomer("c@example.test");
    const refund = await paymentsActions.refundPrepaid({ requestId: key(), customerAccountId: customer.account.id, amount: 30_00, paidFrom: "CASH_BOX", reason: "No credit to refund" });
    expect(refund.ok).toBe(false);
    expect(await audits()).toHaveLength(0);
  });

  it("returns, reversals, manual adjustments and period close write their rows", async () => {
    const shop = await stockedShop();
    const customer = await createSignedUpCustomer("c@example.test", 100_00);
    signInAs(customer.user);
    const bought = await customerActions.recordPurchase({ requestId: key(), quoteVersion: shop.quoteVersion, items: [{ productId: shop.cola.id, quantity: 2 }] });
    if (!bought.ok) throw new Error(bought.message);
    const sale = await db.sale.findUniqueOrThrow({ where: { id: bought.data.saleId }, include: { lines: true } });
    const today = sale.effectiveDate.toISOString().slice(0, 10);

    await recordReturn({
      idempotencyKey: key(),
      actorId: admin.user.id,
      saleId: sale.id,
      lines: [{ saleLineId: sale.lines[0]!.id, quantity: 1, restocked: true }],
      reason: "Wrong item",
      refundTo: "ACCOUNT",
      effectiveDate: today,
    });
    const adjustment = await withSerializableTx((tx) =>
      manualAdjustment(tx, {
        actorId: admin.user.id,
        idempotencyKey: "adj-1",
        effectiveDate: today,
        description: "Bank charge",
        reason: "Statement line",
        lines: [
          { code: ACCOUNT.PAYMENT_FEES, debitCents: 5_00 },
          { code: ACCOUNT.CASH_BOX, creditCents: 5_00 },
        ],
      }),
    );
    // A replayed adjustment returns the same entry and adds no audit row.
    await withSerializableTx((tx) =>
      manualAdjustment(tx, {
        actorId: admin.user.id,
        idempotencyKey: "adj-1",
        effectiveDate: today,
        description: "Bank charge",
        reason: "Statement line",
        lines: [
          { code: ACCOUNT.PAYMENT_FEES, debitCents: 5_00 },
          { code: ACCOUNT.CASH_BOX, creditCents: 5_00 },
        ],
      }),
    );
    await withSerializableTx((tx) => reverseEntry(tx, { entryId: adjustment.id, actorId: admin.user.id, reason: "Entered twice", effectiveDate: today }));
    const period = await db.period.findFirstOrThrow({ where: { status: "OPEN" }, orderBy: { startDate: "asc" } });
    await withSerializableTx((tx) => closePeriod(tx, { periodId: period.id, actorId: admin.user.id }));

    const rows = await audits();
    expect(rows.map((row) => [row.action, row.entity])).toEqual([
      ["SALE_RETURNED", "sale_return"],
      ["MANUAL_ADJUSTMENT", "journal_entry"],
      ["ENTRY_REVERSED", "journal_entry"],
      ["PERIOD_CLOSED", "period"],
    ]);
  });

  it("an audit row is rolled back with the mutation it describes", async () => {
    const period = await db.period.findFirstOrThrow({ where: { status: "OPEN" } });
    await expect(
      withSerializableTx(async (tx) => {
        await closePeriod(tx, { periodId: period.id, actorId: admin.user.id });
        throw new Error("fail after the audit row was written");
      }),
    ).rejects.toThrow("fail after");
    expect(await audits()).toHaveLength(0);
    expect((await db.period.findUniqueOrThrow({ where: { id: period.id } })).status).toBe("OPEN");
  });
});
