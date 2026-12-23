import { beforeEach, describe, expect, it } from "vitest";
import { ACCOUNT, CHART_OF_ACCOUNTS } from "@/lib/shared/chart-of-accounts";
import { fromIsoDate } from "@/lib/shared/dates";
import { seedAll } from "../prisma/seed.mts";
import {
  ACTOR,
  TEST_TODAY,
  createCustomer,
  createPeriod,
  createProduct,
  db,
  freshDatabase,
  insertEntry,
  type Base,
} from "./helpers/db";

// Phase 1 (SPEC build plan): the DATABASE itself rejects every bad write.
// These are A01, A02 and the database half of A17, plus the stock and money
// checks from raw-SQL items 6 and 7. Nothing here goes through app code.

let base: Base;

beforeEach(async () => {
  base = await freshDatabase();
});

describe("seed", () => {
  it("is idempotent and seeds the chart of accounts, period, settings and inactive products", async () => {
    const first = {
      accounts: await db.ledgerAccount.count(),
      periods: await db.period.count(),
      settings: await db.shopSettings.count(),
      products: await db.product.count(),
    };
    await seedAll(db, TEST_TODAY);
    const second = {
      accounts: await db.ledgerAccount.count(),
      periods: await db.period.count(),
      settings: await db.shopSettings.count(),
      products: await db.product.count(),
    };
    expect(first).toEqual(second);
    expect(first.accounts).toBe(CHART_OF_ACCOUNTS.length);
    expect(first.accounts).toBe(21);
    expect(first.periods).toBe(1);
    expect(first.settings).toBe(1);
    expect(first.products).toBeGreaterThan(0);

    const controls = await db.ledgerAccount.findMany({ where: { isControl: true }, select: { code: true } });
    expect(controls.map((row) => row.code).sort()).toEqual([1100, 1200, 2100]);

    const sellable = await db.product.count({ where: { OR: [{ active: true }, { priceCents: { not: null } }] } });
    expect(sellable).toBe(0);

    const period = await db.period.findFirstOrThrow();
    expect(period.status).toBe("OPEN");
    expect(period.startDate).toEqual(fromIsoDate("2026-12-01"));
    expect(period.endDate).toEqual(fromIsoDate("2026-12-31"));
  });
});

describe("A01 — journal entries must balance", () => {
  it("commits a balanced two-line entry and assigns a sequence", async () => {
    const entry = await insertEntry(base, [
      { accountId: base.account(ACCOUNT.CASH_BOX), debitCents: 1000_00 },
      { accountId: base.account(ACCOUNT.OWNER_CAPITAL), creditCents: 1000_00 },
    ]);
    expect(entry.sequence).toBeGreaterThan(0);
    expect(entry.lines).toHaveLength(2);
  });

  it("rejects an unbalanced entry at commit", async () => {
    await expect(
      insertEntry(base, [
        { accountId: base.account(ACCOUNT.CASH_BOX), debitCents: 100 },
        { accountId: base.account(ACCOUNT.OWNER_CAPITAL), creditCents: 90 },
      ]),
    ).rejects.toThrow(/unbalanced/);
    expect(await db.journalEntry.count()).toBe(0);
    expect(await db.journalLine.count()).toBe(0);
  });

  it("rejects a header with no lines", async () => {
    await expect(insertEntry(base, [])).rejects.toThrow(/at least 2/);
    expect(await db.journalEntry.count()).toBe(0);
  });

  it("rejects a single-line entry even when it is 'balanced' at zero", async () => {
    await expect(
      insertEntry(base, [{ accountId: base.account(ACCOUNT.CASH_BOX), debitCents: 100 }]),
    ).rejects.toThrow(/at least 2|unbalanced/);
  });

  it("rejects a two-sided line and a zero line", async () => {
    await expect(
      insertEntry(base, [
        { accountId: base.account(ACCOUNT.CASH_BOX), debitCents: 10, creditCents: 10 },
        { accountId: base.account(ACCOUNT.OWNER_CAPITAL), creditCents: 0 },
      ]),
    ).rejects.toThrow(/journal_line_one_side_check/);
    await expect(
      insertEntry(base, [
        { accountId: base.account(ACCOUNT.CASH_BOX), debitCents: 0, creditCents: 0 },
        { accountId: base.account(ACCOUNT.OWNER_CAPITAL), creditCents: 0 },
      ]),
    ).rejects.toThrow(/journal_line_one_side_check/);
  });

  it("rejects negative amounts on a line", async () => {
    await expect(
      insertEntry(base, [
        { accountId: base.account(ACCOUNT.CASH_BOX), debitCents: -100 },
        { accountId: base.account(ACCOUNT.OWNER_CAPITAL), creditCents: -100 },
      ]),
    ).rejects.toThrow(/journal_line_one_side_check/);
  });
});

describe("control accounts name a customer", () => {
  it("rejects a 1100 line without a customer and a 1000 line with one", async () => {
    const customer = await createCustomer();
    await expect(
      insertEntry(base, [
        { accountId: base.account(ACCOUNT.ACCOUNTS_RECEIVABLE), debitCents: 2500 },
        { accountId: base.account(ACCOUNT.SALES_REVENUE), creditCents: 2500 },
      ]),
    ).rejects.toThrow(/requires a customerAccountId/);
    await expect(
      insertEntry(base, [
        { accountId: base.account(ACCOUNT.CASH_BOX), debitCents: 2500, customerAccountId: customer.id },
        { accountId: base.account(ACCOUNT.SALES_REVENUE), creditCents: 2500 },
      ]),
    ).rejects.toThrow(/must not carry a customerAccountId/);
    await expect(
      insertEntry(base, [
        { accountId: base.account(ACCOUNT.CUSTOMER_PREPAYMENTS), debitCents: 2500 },
        { accountId: base.account(ACCOUNT.SALES_REVENUE), creditCents: 2500 },
      ]),
    ).rejects.toThrow(/requires a customerAccountId/);
  });

  it("accepts a tab sale: 1100 with the customer named", async () => {
    const customer = await createCustomer();
    const entry = await insertEntry(base, [
      { accountId: base.account(ACCOUNT.ACCOUNTS_RECEIVABLE), debitCents: 2500, customerAccountId: customer.id },
      { accountId: base.account(ACCOUNT.SALES_REVENUE), creditCents: 2500 },
    ]);
    expect(entry.lines.find((line) => line.customerAccountId === customer.id)).toBeTruthy();
  });
});

describe("A02 — posted rows are immutable", () => {
  it("fails UPDATE and DELETE on journal entries and lines", async () => {
    const entry = await insertEntry(base, [
      { accountId: base.account(ACCOUNT.CASH_BOX), debitCents: 100 },
      { accountId: base.account(ACCOUNT.OWNER_CAPITAL), creditCents: 100 },
    ]);
    await expect(
      db.journalEntry.update({ where: { id: entry.id }, data: { description: "edited" } }),
    ).rejects.toThrow(/immutable/);
    await expect(
      db.journalLine.update({ where: { id: entry.lines[0]!.id }, data: { debitCents: 999 } }),
    ).rejects.toThrow(/immutable/);
    await expect(db.journalLine.delete({ where: { id: entry.lines[0]!.id } })).rejects.toThrow(/immutable/);
    await expect(db.journalEntry.delete({ where: { id: entry.id } })).rejects.toThrow(/immutable/);
    await expect(db.$executeRaw`DELETE FROM "journal_line"`).rejects.toThrow(/immutable/);

    const stored = await db.journalEntry.findUniqueOrThrow({ where: { id: entry.id }, include: { lines: true } });
    expect(stored.description).toBe("test entry");
    expect(stored.lines).toHaveLength(2);
  });

  it("fails UPDATE and DELETE on stock movements and sales", async () => {
    const product = await createProduct();
    const movement = await db.stockMovement.create({
      data: {
        productId: product.id,
        type: "RECEIPT",
        quantityDelta: 24,
        valueDeltaCents: 480_00,
        sourceType: "test",
        sourceId: "r1",
        actorId: ACTOR,
        effectiveDate: fromIsoDate(TEST_TODAY),
      },
    });
    await expect(
      db.stockMovement.update({ where: { id: movement.id }, data: { quantityDelta: 1 } }),
    ).rejects.toThrow(/immutable/);
    await expect(db.stockMovement.delete({ where: { id: movement.id } })).rejects.toThrow(/immutable/);

    const sale = await db.sale.create({
      data: {
        channel: "ADMIN",
        actorId: ACTOR,
        totalCents: 2500,
        costCents: 2000,
        paidDirectCents: 2500,
        paidDirectMethod: "CASH",
        idempotencyKey: "sale-1",
        requestHash: "h",
        effectiveDate: fromIsoDate(TEST_TODAY),
        lines: {
          create: [{ productId: product.id, nameSnapshot: "Test product", quantity: 1, unitPriceCents: 2500, lineTotalCents: 2500, costCents: 2000 }],
        },
      },
      include: { lines: true },
    });
    await expect(db.sale.update({ where: { id: sale.id }, data: { totalCents: 1 } })).rejects.toThrow(/immutable/);
    await expect(db.saleLine.delete({ where: { id: sale.lines[0]!.id } })).rejects.toThrow(/immutable/);
    await expect(db.sale.delete({ where: { id: sale.id } })).rejects.toThrow(/immutable|restrict|foreign key/i);
  });
});

describe("A17 (database half) — closed periods", () => {
  it("rejects an entry in a CLOSED period and accepts the same entry in the open one", async () => {
    const closed = await createPeriod("2026-11-01", "2026-11-30", "CLOSED");
    const lines = [
      { accountId: base.account(ACCOUNT.CASH_BOX), debitCents: 100 },
      { accountId: base.account(ACCOUNT.OWNER_CAPITAL), creditCents: 100 },
    ];
    await expect(
      insertEntry(base, lines, { periodId: closed.id, effectiveDate: "2026-11-15" }),
    ).rejects.toThrow(/closed/);
    expect(await db.journalEntry.count()).toBe(0);

    const correction = await insertEntry(base, lines, { effectiveDate: TEST_TODAY });
    expect(correction.periodId).toBe(base.periodId);
  });

  it("rejects an effective date outside the entry's period", async () => {
    await expect(
      insertEntry(
        base,
        [
          { accountId: base.account(ACCOUNT.CASH_BOX), debitCents: 100 },
          { accountId: base.account(ACCOUNT.OWNER_CAPITAL), creditCents: 100 },
        ],
        { effectiveDate: "2026-11-15" },
      ),
    ).rejects.toThrow(/outside period/);
  });

  it("the open period itself can still be closed (period rows are not immutable)", async () => {
    const closed = await db.period.update({
      where: { id: base.periodId },
      data: { status: "CLOSED", closedAt: new Date(), closedBy: ACTOR },
    });
    expect(closed.status).toBe("CLOSED");
  });
});

describe("item 6 — stock can never go negative", () => {
  it("rejects a negative quantity, negative value, and value without quantity", async () => {
    const product = await createProduct();
    await db.stockPosition.create({ data: { productId: product.id, quantity: 10, valueCents: 2000 } });
    await expect(
      db.stockPosition.update({ where: { productId: product.id }, data: { quantity: -1, valueCents: 0 } }),
    ).rejects.toThrow(/stock_position_non_negative_check/);
    await expect(
      db.stockPosition.update({ where: { productId: product.id }, data: { valueCents: -1 } }),
    ).rejects.toThrow(/stock_position_non_negative_check/);
    await expect(
      db.stockPosition.update({ where: { productId: product.id }, data: { quantity: -1 } }),
    ).rejects.toThrow(/stock_position_(non_negative|empty_is_worthless)_check/);
    await expect(
      db.stockPosition.update({ where: { productId: product.id }, data: { quantity: 0, valueCents: 5 } }),
    ).rejects.toThrow(/stock_position_empty_is_worthless_check/);
    await expect(
      db.stockPosition.update({ where: { productId: product.id }, data: { quantity: 0, valueCents: 0 } }),
    ).resolves.toMatchObject({ quantity: 0, valueCents: 0 });
  });
});

describe("item 7 — money columns", () => {
  it("rejects a zero payment and a zero refund", async () => {
    const customer = await createCustomer();
    await expect(
      db.payment.create({
        data: { customerAccountId: customer.id, method: "CASH", amountCents: 0, claimedOn: fromIsoDate(TEST_TODAY), submittedById: ACTOR, idempotencyKey: "p0" },
      }),
    ).rejects.toThrow(/payment_amount_positive_check/);
    await expect(
      db.customerRefund.create({
        data: { customerAccountId: customer.id, amountCents: 0, paidFrom: "CASH_BOX", reason: "x", actorId: ACTOR, idempotencyKey: "r0" },
      }),
    ).rejects.toThrow(/customer_refund_amount_positive_check/);
  });

  it("rejects a sale whose funding does not add up to its total, or a direct payment without a method", async () => {
    const product = await createProduct();
    const line = { productId: product.id, nameSnapshot: "Test product", quantity: 1, unitPriceCents: 2500, lineTotalCents: 2500, costCents: 2000 };
    await expect(
      db.sale.create({
        data: { channel: "ADMIN", actorId: ACTOR, totalCents: 2500, costCents: 2000, prepaidAppliedCents: 1000, receivableCents: 1000, idempotencyKey: "s1", requestHash: "h", effectiveDate: fromIsoDate(TEST_TODAY), lines: { create: [line] } },
      }),
    ).rejects.toThrow(/sale_amounts_check/);
    await expect(
      db.sale.create({
        data: { channel: "ADMIN", actorId: ACTOR, totalCents: 2500, costCents: 2000, paidDirectCents: 2500, idempotencyKey: "s2", requestHash: "h", effectiveDate: fromIsoDate(TEST_TODAY), lines: { create: [line] } },
      }),
    ).rejects.toThrow(/sale_direct_method_check/);
    await expect(
      db.sale.create({
        data: { channel: "ADMIN", actorId: ACTOR, totalCents: 2500, costCents: 2000, paidDirectCents: 2500, paidDirectMethod: "CASH", idempotencyKey: "s3", requestHash: "h", effectiveDate: fromIsoDate(TEST_TODAY), lines: { create: [{ ...line, lineTotalCents: 2400 }] } },
      }),
    ).rejects.toThrow(/sale_line_amounts_check/);
  });

  it("rejects an active product without a price, a zero price, and a negative credit limit", async () => {
    await expect(createProduct("NOPRICE", null).then((p) => db.product.update({ where: { id: p.id }, data: { active: true } }))).rejects.toThrow(
      /product_active_needs_price_check/,
    );
    await expect(createProduct("ZERO", 0)).rejects.toThrow(/product_price_positive_check/);
    await expect(createCustomer("neg@example.test", -1)).rejects.toThrow(/customer_account_limit_check/);
  });

  it("rejects a receipt line whose quantity is not packs × units", async () => {
    const product = await createProduct();
    const supplier = await db.supplier.create({ data: { name: "Makro" } });
    await expect(
      db.stockReceipt.create({
        data: {
          supplierId: supplier.id, invoiceRef: "INV-1", receivedOn: fromIsoDate(TEST_TODAY), fundsSource: "CASH_BOX", totalCents: 480_00, actorId: ACTOR, idempotencyKey: "rc1",
          lines: { create: [{ lineNo: 1, productId: product.id, packs: 2, unitsPerPack: 12, quantity: 23, lineCostCents: 480_00, allocatedCostCents: 0 }] },
        },
      }),
    ).rejects.toThrow(/stock_receipt_line_amounts_check/);
  });
});
