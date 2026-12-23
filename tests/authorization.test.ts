import { readdirSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { guard } from "@/lib/server/action-boundary";
import { DomainError } from "@/lib/server/domain-error";
import { ACCOUNT } from "@/lib/shared/chart-of-accounts";
import { autocommit } from "@/lib/server/tx";
import { accountBalances } from "@/app/(app)/admin/accounting/_data/ledger.engine";
import * as customerActions from "@/app/(app)/(customer)/actions";
import * as accountService from "@/app/(app)/(customer)/_data/account.service";
import * as shopService from "@/app/(app)/(customer)/_data/shop.service";
import * as customersAdminActions from "@/app/(app)/admin/customers/actions";
import * as customersAdminService from "@/app/(app)/admin/customers/_data/customers.service";
import * as paymentsAdminActions from "@/app/(app)/admin/payments/actions";
import * as paymentsAdminService from "@/app/(app)/admin/payments/_data/payments.service";
import { TEST_TODAY, db, freshDatabase } from "./helpers/db";
import { createSignedUpCustomer, signInAs, signOut } from "./helpers/session";
import { key, stockedShop } from "./helpers/shop";

// Phase 5, A19: a customer who calls an admin action, or uses another
// customer's ids, is denied and learns nothing. The session lookup is the
// only thing replaced; session.ts, the services, the engine and Postgres are
// real.

vi.mock("@/lib/server/auth", async () => {
  const { currentSession } = await import("./helpers/session");
  return { auth: { api: { getSession: async () => currentSession() } } };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

const FORBIDDEN = "Only the shop owner can do that.";

let shop: Awaited<ReturnType<typeof stockedShop>>;
let admin: Awaited<ReturnType<typeof createSignedUpCustomer>>;
let alice: Awaited<ReturnType<typeof createSignedUpCustomer>>;
let bob: Awaited<ReturnType<typeof createSignedUpCustomer>>;

beforeEach(async () => {
  await freshDatabase();
  shop = await stockedShop();
  admin = await createSignedUpCustomer("owner@example.test", 0, "ADMIN");
  alice = await createSignedUpCustomer("alice@example.test", 100_00);
  bob = await createSignedUpCustomer("bob@example.test", 100_00);
  signOut();
});

const purchase = (items = [{ productId: shop.cola.id, quantity: 1 }]) => ({
  requestId: key(),
  quoteVersion: shop.quoteVersion,
  items,
});

const claim = (overrides: Record<string, unknown> = {}) => ({
  requestId: key(),
  method: "EFT",
  amount: 100_00,
  reference: null,
  paidOn: TEST_TODAY,
  note: null,
  ...overrides,
});

/** Everything that would change if a denied call had done anything. */
async function fingerprint() {
  const [entries, sales, payments, customers, audits, movements] = await Promise.all([
    db.journalEntry.count(),
    db.sale.count(),
    db.payment.findMany({ select: { id: true, status: true }, orderBy: { id: "asc" } }),
    db.customerAccount.findMany({ select: { id: true, status: true, creditLimitCents: true }, orderBy: { id: "asc" } }),
    db.auditEvent.count(),
    db.stockMovement.count(),
  ]);
  const requests = await db.correctionRequest.findMany({ select: { id: true, status: true }, orderBy: { id: "asc" } });
  return { entries, sales, payments, customers, audits, movements, requests };
}

/** Every admin action with a payload that would SUCCEED for the owner. */
async function adminCalls() {
  signInAs(alice.user);
  const pendingA = await customerActions.submitPaymentClaim(claim());
  const pendingB = await customerActions.submitPaymentClaim(claim({ amount: 50_00 }));
  if (!pendingA.ok || !pendingB.ok) throw new Error("fixture claims failed");
  signOut();
  const correctionRequestId = (await db.correctionRequest.create({ data: { customerAccountId: bob.account.id, message: "Wrong item" } })).id;
  return {
    inviteCustomer: () => customersAdminActions.inviteCustomer({ email: "new@example.test", displayName: "New Person" }),
    setCreditLimit: () => customersAdminActions.setCreditLimit({ customerAccountId: alice.account.id, creditLimit: 5000_00 }),
    setCustomerStatus: () => customersAdminActions.setCustomerStatus({ customerAccountId: bob.account.id, status: "DISABLED" }),
    approvePayment: () => paymentsAdminActions.approvePayment({ paymentId: pendingA.data.claimId, externalRef: null }),
    rejectPayment: () => paymentsAdminActions.rejectPayment({ paymentId: pendingB.data.claimId, reason: "Not on the statement" }),
    recordPayment: () =>
      paymentsAdminActions.recordPayment({ requestId: key(), customerAccountId: alice.account.id, method: "CASH", amount: 20_00, externalRef: null, note: null }),
    resolveCorrectionRequest: () =>
      customersAdminActions.resolveCorrectionRequest({ requestId: correctionRequestId, outcome: "RESOLVED", resolution: "Fixed" }),
    refundPrepaid: () =>
      paymentsAdminActions.refundPrepaid({ requestId: key(), customerAccountId: alice.account.id, amount: 1_00, paidFrom: "CASH_BOX", reason: "Leaving" }),
  };
}

describe("A19: a customer calling admin actions", () => {
  it("is denied by every admin action, with one fixed message and nothing changed", async () => {
    const calls = await adminCalls();
    // The test must cover every admin action that exists.
    expect(Object.keys(calls).sort()).toEqual(
      [...Object.keys(customersAdminActions), ...Object.keys(paymentsAdminActions)].sort(),
    );
    const before = await fingerprint();

    signInAs(alice.user);
    for (const [name, call] of Object.entries(calls)) {
      const result = await call();
      expect(result, name).toEqual({ ok: false, message: FORBIDDEN });
    }
    expect(await fingerprint()).toEqual(before);
  });

  it("is denied before the input is even looked at: a missing record reads the same as a real one", async () => {
    signInAs(alice.user);
    const missing = "00000000-0000-4000-8000-000000000000";
    expect(await paymentsAdminActions.approvePayment({ paymentId: missing, externalRef: null })).toEqual({ ok: false, message: FORBIDDEN });
    expect(await customersAdminActions.setCreditLimit({ customerAccountId: missing, creditLimit: 1 })).toEqual({ ok: false, message: FORBIDDEN });
    expect(await customersAdminActions.inviteCustomer({ email: bob.account.email, displayName: "Bob" })).toEqual({ ok: false, message: FORBIDDEN });
  });

  it("the same calls succeed for the owner, so the denial is the role and nothing else", async () => {
    const calls = await adminCalls();
    signInAs(admin.user);
    // Order matters only for the refund, which needs the credit the approval creates.
    for (const name of ["inviteCustomer", "setCreditLimit", "setCustomerStatus", "approvePayment", "rejectPayment", "recordPayment", "refundPrepaid", "resolveCorrectionRequest"] as const) {
      const result = await calls[name]();
      expect(result.ok, `${name}: ${result.ok ? "" : result.message}`).toBe(true);
    }
  });

  it("every exported function of every admin service refuses a customer and a signed-out visitor", async () => {
    // Found on disk, so a service added in a later phase is covered the day it is written.
    const adminDir = path.resolve(import.meta.dirname, "../src/app/(app)/admin");
    const files = readdirSync(adminDir, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".service.ts"));
    expect(files.length).toBeGreaterThanOrEqual(3);

    let checked = 0;
    for (const file of files) {
      const exported = (await import(/* @vite-ignore */ path.join(adminDir, file))) as Record<string, unknown>;
      for (const [name, fn] of Object.entries(exported)) {
        if (typeof fn !== "function") continue;
        signInAs(alice.user);
        const asCustomer = await (fn as () => Promise<unknown>)().then(
          () => "resolved",
          (error: unknown) => error,
        );
        expect(asCustomer, `${file} ${name} as customer`).toBeInstanceOf(DomainError);
        expect((asCustomer as DomainError).code, `${file} ${name}`).toBe("FORBIDDEN");
        expect((asCustomer as DomainError).message).toBe(FORBIDDEN);

        signOut();
        const asVisitor = await (fn as () => Promise<unknown>)().then(
          () => "resolved",
          (error: unknown) => error,
        );
        // next/navigation's redirect("/sign-in") is a thrown control-flow error.
        expect(String((asVisitor as { digest?: string }).digest), `${file} ${name} signed out`).toContain("NEXT_REDIRECT");
        expect(String((asVisitor as { digest?: string }).digest)).toContain("/sign-in");
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThanOrEqual(10);
  });

  it("admin reads are closed too", async () => {
    signInAs(alice.user);
    await expect(customersAdminService.listCustomers(50)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(paymentsAdminService.listPendingClaims(50)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("A19: a customer using another customer's ids", () => {
  it("cannot read another customer's receipt: it looks exactly like a sale that does not exist", async () => {
    signInAs(bob.user);
    const bobsReceipt = await shopService.recordPurchase(purchase());

    signInAs(alice.user);
    expect(await shopService.getReceipt(bobsReceipt.id)).toBeNull();
    expect(await shopService.getReceipt("00000000-0000-4000-8000-000000000000")).toBeNull();

    signInAs(bob.user);
    expect((await shopService.getReceipt(bobsReceipt.id))?.id).toBe(bobsReceipt.id);
  });

  it("cannot buy on another customer's account: the request has no place for a customer id", async () => {
    signInAs(alice.user);
    for (const smuggled of [
      { customerAccountId: bob.account.id },
      { actorId: bob.user.id },
      { paidDirectMethod: "CASH" },
      { channel: "ADMIN" },
      { effectiveDate: "2020-01-01" },
    ]) {
      const result = await customerActions.recordPurchase({ ...purchase(), ...smuggled });
      expect(result.ok, JSON.stringify(smuggled)).toBe(false);
    }
    const priced = await customerActions.recordPurchase({
      ...purchase(),
      items: [{ productId: shop.cola.id, quantity: 1, unitPriceCents: 1 }],
    });
    expect(priced.ok).toBe(false);
    expect(await db.sale.count()).toBe(0);

    // The honest request lands on the caller's own account, at the server's price.
    const ok = await customerActions.recordPurchase(purchase());
    expect(ok.ok).toBe(true);
    const sale = await db.sale.findFirstOrThrow();
    expect(sale).toMatchObject({ customerAccountId: alice.account.id, actorId: alice.user.id, channel: "SELF_SERVICE", totalCents: 25_00 });
  });

  it("cannot file a payment claim against another customer's account", async () => {
    signInAs(alice.user);
    const smuggled = await customerActions.submitPaymentClaim(claim({ customerAccountId: bob.account.id }));
    expect(smuggled.ok).toBe(false);
    const status = await customerActions.submitPaymentClaim(claim({ status: "VERIFIED" }));
    expect(status.ok).toBe(false);
    expect(await db.payment.count()).toBe(0);

    const ok = await customerActions.submitPaymentClaim(claim());
    expect(ok.ok).toBe(true);
    expect(await db.payment.findFirstOrThrow()).toMatchObject({
      customerAccountId: alice.account.id,
      submittedById: alice.user.id,
      status: "PENDING",
    });
    expect(await db.journalEntry.count({ where: { eventType: "PAYMENT_VERIFIED" } })).toBe(0);
  });

  it("sees only their own balance and their own claims", async () => {
    signInAs(bob.user);
    await customerActions.submitPaymentClaim(claim({ amount: 77_00 }));
    await shopService.recordPurchase(purchase());

    signInAs(alice.user);
    expect(await accountService.listMyClaims(50)).toEqual([]);
    expect(await accountService.getBalance()).toMatchObject({ balanceCents: 0, owedCents: 0, prepaidCents: 0 });

    signInAs(bob.user);
    expect(await accountService.getBalance()).toMatchObject({ balanceCents: -25_00, owedCents: 25_00 });
    expect((await accountService.listMyClaims(50)).map((row) => row.amountCents)).toEqual([77_00]);
  });

  it("cannot reuse another customer's request id to read their purchase", async () => {
    signInAs(bob.user);
    const bobsRequest = purchase();
    expect((await customerActions.recordPurchase(bobsRequest)).ok).toBe(true);

    signInAs(alice.user);
    const replay = await customerActions.recordPurchase(bobsRequest);
    expect(replay).toEqual({ ok: false, message: "This request id was already used for a different purchase." });
    expect(await db.sale.count()).toBe(1);
  });
});

describe("A19: nothing a customer receives carries cost or other people's data", () => {
  it("the storefront, receipts and claims have no cost, margin, sku or actor fields", async () => {
    signInAs(alice.user);
    const storefront = await shopService.getStorefront();
    const receipt = await shopService.recordPurchase(purchase());
    const mine = await accountService.submitPaymentClaim({ requestId: key(), method: "CASH", amount: 10_00, reference: null, paidOn: TEST_TODAY, note: null });

    const text = JSON.stringify({ storefront, receipt, mine, balance: await accountService.getBalance() });
    for (const banned of ["cost", "Cost", "sku", "actorId", "submittedById", "verifiedById", "idempotencyKey", "requestHash", "customerAccountId", "lowStockThreshold"]) {
      expect(text, banned).not.toContain(banned);
    }
    expect(Object.keys(storefront.products[0]!).sort()).toEqual(["available", "category", "id", "name", "priceCents", "runningLow", "size"]);
    expect(Object.keys(receipt).sort()).toEqual(["date", "fromPrepaidCents", "id", "lines", "onTabCents", "paidNowCents", "postedAt", "totalCents"]);
  });

  it("an unexpected fault reaches the client as a generic message, and the log does not quote it", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const fault = Object.assign(new Error('duplicate key: (email)=(alice@example.test) balance 2500'), { code: "P2002" });
      const result = await guard("approvePayment", async () => {
        throw fault;
      });
      expect(result).toEqual({ ok: false, message: "Something went wrong on our side. Try again." });
      const logged = spy.mock.calls.flat().join(" ");
      expect(logged).toContain("approvePayment");
      expect(logged).toContain("P2002");
      expect(logged).not.toContain("alice@example.test");
      expect(logged).not.toContain("2500");
    } finally {
      spy.mockRestore();
    }
  });

  it("a broken business rule reaches the client as its own message", async () => {
    signInAs(admin.user);
    expect(await paymentsAdminActions.approvePayment({ paymentId: key(), externalRef: null })).toEqual({
      ok: false,
      message: "That payment does not exist.",
    });
  });
});

describe("a signed-in user whose account was disabled", () => {
  it("is refused by every customer service, though their session is still alive", async () => {
    await db.customerAccount.update({ where: { id: alice.account.id }, data: { status: "DISABLED" } });
    signInAs(alice.user);
    const message = "This account is disabled. Ask the shop owner.";
    expect(await customerActions.recordPurchase(purchase())).toEqual({ ok: false, message });
    expect(await customerActions.submitPaymentClaim(claim())).toEqual({ ok: false, message });
    await expect(shopService.getStorefront()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(accountService.getBalance()).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await db.sale.count()).toBe(0);
  });

  it("a signed-out visitor is sent to /sign-in by customer services", async () => {
    signOut();
    await expect(shopService.getStorefront()).rejects.toMatchObject({ digest: expect.stringContaining("/sign-in") });
  });
});

describe("the ledger after the owner's actions", () => {
  it("still balances, and an approved claim is not revenue", async () => {
    const calls = await adminCalls();
    signInAs(admin.user);
    expect((await calls.approvePayment()).ok).toBe(true);
    const rows = await accountBalances(autocommit(), "2099-12-31");
    const revenue = rows.find((row) => row.code === ACCOUNT.SALES_REVENUE)!.balanceCents;
    const prepaid = rows.find((row) => row.code === ACCOUNT.CUSTOMER_PREPAYMENTS)!.balanceCents;
    expect(revenue).toBe(0);
    expect(prepaid).toBe(100_00);
    expect(rows.reduce((sum, row) => sum + row.debitCents, 0)).toBe(rows.reduce((sum, row) => sum + row.creditCents, 0));
  });
});
