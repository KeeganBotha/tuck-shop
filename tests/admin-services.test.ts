import { beforeEach, describe, expect, it, vi } from "vitest";
import { autocommit } from "@/lib/server/tx";
import { ACCOUNT } from "@/lib/shared/chart-of-accounts";
import * as accountingActions from "@/app/(app)/admin/accounting/actions";
import * as accountingService from "@/app/(app)/admin/accounting/_data/accounting.service";
import { accountBalances } from "@/app/(app)/admin/accounting/_data/ledger.engine";
import * as customersActions from "@/app/(app)/admin/customers/actions";
import * as customersService from "@/app/(app)/admin/customers/_data/customers.service";
import * as moneyActions from "@/app/(app)/admin/money/actions";
import * as moneyService from "@/app/(app)/admin/money/_data/money.service";
import * as paymentsService from "@/app/(app)/admin/payments/_data/payments.service";
import * as salesActions from "@/app/(app)/admin/sales/actions";
import * as salesService from "@/app/(app)/admin/sales/_data/sales.service";
import * as settingsActions from "@/app/(app)/admin/settings/actions";
import * as settingsService from "@/app/(app)/admin/settings/_data/settings.service";
import * as stockActions from "@/app/(app)/admin/stock/actions";
import { reconcilePositions } from "@/app/(app)/admin/stock/_data/inventory.engine";
import * as stockService from "@/app/(app)/admin/stock/_data/stock.service";
import * as suppliersActions from "@/app/(app)/admin/suppliers/actions";
import * as customerActions from "@/app/(app)/(customer)/actions";
import { TEST_TODAY, db, freshDatabase } from "./helpers/db";
import { createSignedUpCustomer, signInAs } from "./helpers/session";
import { key, stockedShop } from "./helpers/shop";

// Phase 6: the admin services behind every screen, driven through their
// actions as the owner. Real session.ts, services, engines and Postgres.

vi.mock("@/lib/server/auth", async () => {
  const { currentSession } = await import("./helpers/session");
  return { auth: { api: { getSession: async () => currentSession() } } };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

let admin: Awaited<ReturnType<typeof createSignedUpCustomer>>;
let shop: Awaited<ReturnType<typeof stockedShop>>;

const balance = async (code: number) => (await accountBalances(autocommit(), "2099-12-31")).find((row) => row.code === code)!.balanceCents;
const stockOf = async (productId: string) => (await db.stockPosition.findUnique({ where: { productId } })) ?? { quantity: 0, valueCents: 0 };
const auditActions = async () => (await db.auditEvent.findMany({ orderBy: { createdAt: "asc" } })).map((row) => row.action);
const ok = <T,>(result: { ok: true; data: T } | { ok: false; message: string }): T => {
  if (!result.ok) throw new Error(`expected ok, got: ${result.message}`);
  return result.data;
};

/** The books and the stock records agree with each other. */
async function expectInStep() {
  expect(await reconcilePositions(autocommit())).toEqual([]);
  const positions = await db.stockPosition.aggregate({ _sum: { valueCents: true } });
  expect(await balance(ACCOUNT.INVENTORY)).toBe(positions._sum.valueCents ?? 0);
  const rows = await accountBalances(autocommit(), "2099-12-31");
  expect(rows.reduce((sum, row) => sum + row.debitCents, 0)).toBe(rows.reduce((sum, row) => sum + row.creditCents, 0));
}

beforeEach(async () => {
  await freshDatabase();
  shop = await stockedShop(); // capital 1000, cola 10 @ 20.00 (price 25), chips 10 @ 8.00 (price 12)
  admin = await createSignedUpCustomer("owner@example.test", 0, "ADMIN");
  signInAs(admin.user);
});

const product = (overrides: Record<string, unknown> = {}) => ({
  sku: "drk-fanta-330",
  name: "Fanta Orange",
  size: "330ml",
  category: "DRINKS",
  price: "14.50",
  lowStockThreshold: "3",
  active: true,
  ...overrides,
});

describe("products", () => {
  it("creates a product from form text, upper-cases the stock code and audits it", async () => {
    const { id } = ok(await stockActions.createProduct(product()));
    expect(await db.product.findUniqueOrThrow({ where: { id } })).toMatchObject({
      sku: "DRK-FANTA-330",
      priceCents: 14_50,
      lowStockThreshold: 3,
      active: true,
    });
    expect(await auditActions()).toEqual(["PRODUCT_CREATED"]);
  });

  it("will not put a product on sale without a price (rule 6)", async () => {
    expect(await stockActions.createProduct(product({ price: "", active: true }))).toEqual({
      ok: false,
      message: "Set a price before putting the product on sale.",
    });
    const { id } = ok(await stockActions.createProduct(product({ price: "", active: false })));
    expect((await db.product.findUniqueOrThrow({ where: { id } })).priceCents).toBeNull();
  });

  it("rejects a duplicate stock code, bad fields and unknown keys", async () => {
    ok(await stockActions.createProduct(product()));
    expect(await stockActions.createProduct(product({ name: "Other" }))).toEqual({
      ok: false,
      message: "Another product already uses that stock code.",
    });
    const bad = await stockActions.createProduct(product({ sku: "x y", price: "abc", category: "TOYS" }));
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(Object.keys(bad.fieldErrors ?? {}).sort()).toEqual(["category", "price", "sku"]);
    expect((await stockActions.createProduct({ ...product({ sku: "ZZ-1" }), costCents: 1 })).ok).toBe(false);
  });

  it("a price change is audited and makes every open quote stale", async () => {
    const buyer = await createSignedUpCustomer("b@example.test", 100_00);
    const before = await stockService.getProduct(shop.cola.id);
    ok(await stockActions.updateProduct({ ...product({ sku: before!.sku, name: before!.name, price: "27.00" }), id: shop.cola.id }));
    expect((await auditActions()).slice(-2)).toEqual(["PRICE_CHANGED", "PRODUCT_UPDATED"]);
    const audit = await db.auditEvent.findFirstOrThrow({ where: { action: "PRICE_CHANGED" } });
    expect(audit.metadata).toEqual({ fromCents: 25_00, toCents: 27_00 });

    signInAs(buyer.user);
    const stale = await customerActions.recordPurchase({ requestId: key(), quoteVersion: shop.quoteVersion, items: [{ productId: shop.cola.id, quantity: 1 }] });
    expect(stale.ok).toBe(false);
    expect(await db.sale.count()).toBe(0);
  });

  it("archives only when no stock is left, and an archived product leaves the list", async () => {
    const blocked = await stockActions.archiveProduct({ id: shop.cola.id });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.message).toContain("still has 10 in stock");

    const { id } = ok(await stockActions.createProduct(product()));
    ok(await stockActions.archiveProduct({ id }));
    ok(await stockActions.archiveProduct({ id })); // repeating it changes nothing
    expect((await stockService.getProducts()).some((row) => row.id === id)).toBe(false);
    expect(await db.product.count({ where: { id, archivedAt: { not: null }, active: false } })).toBe(1);
    expect((await auditActions()).filter((action) => action === "PRODUCT_ARCHIVED")).toHaveLength(1);
    expect((await stockActions.updateProduct({ ...product(), id })).ok).toBe(false);
  });
});

describe("suppliers", () => {
  it("creates and renames, and refuses a duplicate name in any casing", async () => {
    const { id } = ok(await suppliersActions.createSupplier({ name: "Checkers", contact: "" }));
    expect((await suppliersActions.createSupplier({ name: "makro", contact: null })).ok).toBe(false);
    ok(await suppliersActions.updateSupplier({ id, name: "Checkers Hyper", contact: "Sandton" }));
    expect(await db.supplier.findUniqueOrThrow({ where: { id } })).toMatchObject({ name: "Checkers Hyper", contact: "Sandton" });
    expect((await suppliersActions.updateSupplier({ id, name: "MAKRO", contact: null })).ok).toBe(false);
  });
});

describe("stock receipts", () => {
  const receipt = (overrides: Record<string, unknown> = {}) => ({
    requestId: key(),
    supplierId: shop.supplierId,
    invoiceRef: "INV-2",
    receivedOn: TEST_TODAY,
    fundsSource: "CASH_BOX",
    directCost: "30.00",
    lines: [
      { productId: shop.cola.id, packs: "2", unitsPerPack: "6", lineCost: "240.00" },
      { productId: shop.chips.id, packs: "1", unitsPerPack: "12", lineCost: "120" },
    ],
    ...overrides,
  });

  it("converts packs to units, lands the direct cost, posts once and stays in step", async () => {
    const request = receipt();
    const first = ok(await stockActions.receiveStock(request));
    const replay = ok(await stockActions.receiveStock(request));
    expect(replay).toEqual(first);

    expect(await stockOf(shop.cola.id)).toMatchObject({ quantity: 22, valueCents: 200_00 + 240_00 + 20_00 });
    expect(await stockOf(shop.chips.id)).toMatchObject({ quantity: 22, valueCents: 80_00 + 120_00 + 10_00 });
    expect(await db.stockReceipt.count()).toBe(2);
    expect((await auditActions()).filter((action) => action === "STOCK_RECEIVED")).toHaveLength(1);
    await expectInStep();

    const { receipts, total } = await stockService.getReceipts(20);
    expect(total).toBe(2);
    expect(receipts.find((row) => row.invoiceRef === "INV-2")).toMatchObject({ supplierName: "Makro", totalCents: 390_00, lineCount: 2, entryId: first.entryId });
  });

  it("refuses a future date, a repeated invoice number and an empty receipt", async () => {
    expect((await stockActions.receiveStock(receipt({ receivedOn: "2099-01-01" }))).ok).toBe(false);
    expect((await stockActions.receiveStock(receipt({ invoiceRef: "INV-1" }))).ok).toBe(false);
    expect((await stockActions.receiveStock(receipt({ lines: [] }))).ok).toBe(false);
    expect(await db.stockReceipt.count()).toBe(1);
    await expectInStep();
  });

  it("the receipt form gets the last unit cost of each product", async () => {
    const data = await stockService.getReceiveFormData();
    expect(data.suppliers.map((row) => row.name)).toEqual(["Makro"]);
    expect(data.lastCosts.find((row) => row.productId === shop.cola.id)).toMatchObject({
      supplierName: "Makro",
      unitsPerPack: 10,
      unitCostCents: 20_00,
      landedUnitCostCents: 20_00,
    });
  });
});

describe("losses and owner withdrawals", () => {
  it("a loss is an expense at cost; a retried request takes the stock out once", async () => {
    const request = { requestId: key(), kind: "LOSS", productId: shop.cola.id, quantity: "2", reason: "Burst in the fridge" };
    const first = ok(await stockActions.recordStockAdjustment(request));
    const replay = ok(await stockActions.recordStockAdjustment(request));
    expect(replay).toEqual(first);
    expect(first.entryId).toBeTruthy();
    expect((await stockOf(shop.cola.id)).quantity).toBe(8);
    expect(await balance(ACCOUNT.STOCK_LOSSES)).toBe(40_00);
    expect(await balance(ACCOUNT.SALES_REVENUE)).toBe(0);
    expect((await auditActions()).filter((action) => action === "STOCK_LOSS")).toHaveLength(1);
    await expectInStep();
  });

  it("stock the owner takes is drawings, never an expense", async () => {
    ok(await stockActions.recordStockAdjustment({ requestId: key(), kind: "OWNER_WITHDRAWAL", productId: shop.chips.id, quantity: 3, reason: "Took home" }));
    expect(await balance(ACCOUNT.OWNER_DRAWINGS)).toBe(24_00);
    expect(await balance(ACCOUNT.STOCK_LOSSES)).toBe(0);
    await expectInStep();
  });

  it("refuses more than is on hand, and needs a reason", async () => {
    const tooMany = await stockActions.recordStockAdjustment({ requestId: key(), kind: "LOSS", productId: shop.cola.id, quantity: 11, reason: "x" });
    expect(tooMany).toEqual({ ok: false, message: "Only 10 of Test product left." });
    expect((await stockActions.recordStockAdjustment({ requestId: key(), kind: "LOSS", productId: shop.cola.id, quantity: 1, reason: " " })).ok).toBe(false);
    expect((await stockOf(shop.cola.id)).quantity).toBe(10);
  });
});

describe("stock counts (rule 8)", () => {
  const counted = (cola: number, chips: number, reasons: [string, string] = ["", ""]) => ({
    lines: [
      { productId: shop.cola.id, counted: String(cola), reason: reasons[0] },
      { productId: shop.chips.id, counted: String(chips), reason: reasons[1] },
    ],
  });

  it("a draft posts nothing; approval posts shortages and surpluses once", async () => {
    const entriesBefore = await db.journalEntry.count();
    const { countId } = ok(await stockActions.saveStockCount(counted(8, 11, ["Two missing", "Found one behind the shelf"])));
    expect(await db.journalEntry.count()).toBe(entriesBefore);
    expect((await stockOf(shop.cola.id)).quantity).toBe(10);
    expect((await stockService.getStockCount(countId))?.lines.map((line) => [line.expected, line.counted])).toEqual([[10, 8], [10, 11]]);

    expect(ok(await stockActions.approveStockCount({ countId }))).toEqual({ shortages: 1, surpluses: 1 });
    expect(ok(await stockActions.approveStockCount({ countId }))).toEqual({ shortages: 1, surpluses: 1 }); // replay
    expect((await stockOf(shop.cola.id)).quantity).toBe(8);
    expect((await stockOf(shop.chips.id)).quantity).toBe(11);
    expect(await balance(ACCOUNT.STOCK_LOSSES)).toBe(40_00);
    expect(await balance(ACCOUNT.STOCK_ADJUSTMENT_GAINS)).toBe(8_00);
    expect(await db.journalEntry.count()).toBe(entriesBefore + 2);
    expect((await auditActions()).filter((action) => action === "STOCK_COUNT_APPROVED")).toHaveLength(1);
    expect((await stockService.getStockCounts(10))[0]).toMatchObject({ id: countId, status: "APPROVED" });
    await expectInStep();
  });

  it("needs a reason for every difference, and none when the count matches", async () => {
    expect(await stockActions.saveStockCount(counted(9, 10))).toEqual({ ok: false, message: "Say why Test product is short." });
    const { countId } = ok(await stockActions.saveStockCount(counted(10, 10)));
    expect(ok(await stockActions.approveStockCount({ countId }))).toEqual({ shortages: 0, surpluses: 0 });
    await expectInStep();
  });

  it("refuses to approve once stock has moved since the count, and posts nothing", async () => {
    const { countId } = ok(await stockActions.saveStockCount(counted(8, 10, ["Two missing", ""])));
    ok(await stockActions.recordStockAdjustment({ requestId: key(), kind: "LOSS", productId: shop.cola.id, quantity: 1, reason: "Dropped" }));
    const result = await stockActions.approveStockCount({ countId });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain("had 10 in stock when you counted and has 9 now");
    expect((await stockOf(shop.cola.id)).quantity).toBe(9);
    expect((await stockService.getStockCount(countId))?.status).toBe("DRAFT");

    ok(await stockActions.discardStockCount({ countId }));
    expect((await stockActions.approveStockCount({ countId })).ok).toBe(false);
    expect(await stockService.getStockCounts(10)).toEqual([]);
    await expectInStep();
  });

  it("an approved count cannot be discarded", async () => {
    const { countId } = ok(await stockActions.saveStockCount(counted(10, 10)));
    ok(await stockActions.approveStockCount({ countId }));
    expect((await stockActions.discardStockCount({ countId })).ok).toBe(false);
  });
});

describe("sales recorded by the owner", () => {
  const sale = (overrides: Record<string, unknown> = {}) => ({
    requestId: key(),
    quoteVersion: shop.quoteVersion,
    customerAccountId: "",
    paidWith: "CASH",
    items: [{ productId: shop.cola.id, quantity: "2" }],
    ...overrides,
  });

  it("a walk-up cash sale posts sale and payment as one entry with no customer", async () => {
    const { saleId, entryId } = ok(await salesActions.recordManualSale(sale()));
    expect(await db.sale.findUniqueOrThrow({ where: { id: saleId } })).toMatchObject({
      customerAccountId: null,
      channel: "ADMIN",
      actorId: admin.user.id,
      totalCents: 50_00,
      paidDirectCents: 50_00,
      paidDirectMethod: "CASH",
    });
    expect(await db.journalEntry.count({ where: { sourceType: "sale", sourceId: saleId } })).toBe(1);
    expect(await balance(ACCOUNT.SALES_REVENUE)).toBe(50_00);
    expect(await balance(ACCOUNT.ACCOUNTS_RECEIVABLE)).toBe(0);
    const detail = await salesService.getSale(saleId);
    expect(detail).toMatchObject({ customerName: null, entryId, returns: [] });
    await expectInStep();
  });

  it("a sale on a customer's account uses their tab, and needs a customer", async () => {
    const thabo = await createSignedUpCustomer("thabo@example.test", 100_00);
    expect(await salesActions.recordManualSale(sale({ paidWith: "ACCOUNT" }))).toEqual({
      ok: false,
      message: "Choose the customer whose account this goes on, or choose how the buyer paid.",
    });
    const { saleId } = ok(await salesActions.recordManualSale(sale({ paidWith: "ACCOUNT", customerAccountId: thabo.account.id })));
    expect(await db.sale.findUniqueOrThrow({ where: { id: saleId } })).toMatchObject({ customerAccountId: thabo.account.id, receivableCents: 50_00 });
    const { sales, total } = await salesService.getSales(20);
    expect(total).toBe(1);
    expect(sales[0]).toMatchObject({ customerName: "thabo", totalCents: 50_00, channel: "ADMIN" });
    const { customers } = await customersService.getCustomersWithBalances(50);
    expect(customers.find((row) => row.id === thabo.account.id)).toMatchObject({ balanceCents: -50_00, owedCents: 50_00, prepaidCents: 0 });
  });

  it("the owner's form cannot set a price either, and a stale quote is refused", async () => {
    expect((await salesActions.recordManualSale({ ...sale(), items: [{ productId: shop.cola.id, quantity: 1, unitPriceCents: 1 }] })).ok).toBe(false);
    expect((await salesActions.recordManualSale(sale({ quoteVersion: "old" }))).ok).toBe(false);
    expect(await db.sale.count()).toBe(0);
  });

  it("the sale form lists active customers and the current quote", async () => {
    const off = await createSignedUpCustomer("off@example.test");
    await db.customerAccount.update({ where: { id: off.account.id }, data: { status: "DISABLED" } });
    const data = await salesService.getSaleFormData();
    expect(data.quoteVersion).toBe(shop.quoteVersion);
    expect(data.customers.map((row) => row.displayName)).toEqual(["owner"]);
    expect(data.products.map((row) => row.priceCents).sort()).toEqual([12_00, 25_00]);
  });
});

describe("returns", () => {
  it("a partial return refunds the account, restocks at the original cost and is bounded", async () => {
    const thabo = await createSignedUpCustomer("thabo@example.test", 100_00);
    const { saleId } = ok(
      await salesActions.recordManualSale({
        requestId: key(),
        quoteVersion: shop.quoteVersion,
        customerAccountId: thabo.account.id,
        paidWith: "ACCOUNT",
        items: [{ productId: shop.cola.id, quantity: 3 }, { productId: shop.chips.id, quantity: 1 }],
      }),
    );
    const detail = (await salesService.getSale(saleId))!;
    const colaLine = detail.sale.lines.find((line) => line.productId === shop.cola.id)!;
    const chipsLine = detail.sale.lines.find((line) => line.productId === shop.chips.id)!;
    const request = (quantity: number) => ({
      requestId: key(),
      saleId,
      refundTo: "ACCOUNT",
      reason: "Took the wrong one",
      lines: [
        { saleLineId: colaLine.id, quantity: String(quantity), restocked: true },
        { saleLineId: chipsLine.id, quantity: "0", restocked: true },
      ],
    });

    const first = ok(await salesActions.recordSaleReturn(request(2)));
    expect((await stockOf(shop.cola.id)).quantity).toBe(9);
    expect(await balance(ACCOUNT.ACCOUNTS_RECEIVABLE)).toBe(87_00 - 50_00);
    const after = (await salesService.getSale(saleId))!;
    expect(after.returnedByLine).toEqual({ [colaLine.id]: 2 });
    expect(after.returns).toHaveLength(1);
    expect(after.returns[0]).toMatchObject({ amountCents: 50_00, entryId: first.entryId });

    const tooMany = await salesActions.recordSaleReturn(request(2));
    expect(tooMany).toEqual({ ok: false, message: "Only 1 of Test product 1 unit can still be returned." });
    expect(await salesActions.recordSaleReturn(request(0))).toEqual({ ok: false, message: "Enter how many of at least one item came back." });
    expect((await auditActions()).filter((action) => action === "SALE_RETURNED")).toHaveLength(1);
    await expectInStep();
  });
});

describe("money events", () => {
  const event = (overrides: Record<string, unknown> = {}) => ({
    requestId: key(),
    kind: "EXPENSE",
    amount: "45.00",
    fee: "",
    fromSource: "CASH_BOX",
    toSource: "",
    expenseCode: "5300",
    supplierId: "",
    description: "Uber to Makro",
    date: TEST_TODAY,
    ...overrides,
  });

  it("records an expense once, with its entry and audit row", async () => {
    const request = event();
    const first = ok(await moneyActions.recordCashEvent(request));
    expect(ok(await moneyActions.recordCashEvent(request))).toEqual(first);
    expect(await balance(ACCOUNT.TRANSPORT)).toBe(45_00);
    expect(await balance(ACCOUNT.CASH_BOX)).toBe(1000_00 - 280_00 - 45_00);
    expect((await auditActions()).filter((action) => action === "CASH_EVENT_RECORDED")).toHaveLength(1);
    const { events, total } = await moneyService.getCashEvents(20);
    expect(total).toBe(1);
    expect(events[0]).toMatchObject({ kind: "EXPENSE", amountCents: 45_00, expenseCode: 5300, entryId: first.entryId });
  });

  it("a Zapper settlement clears 1020 and books the fee (A08 through the form)", async () => {
    const thabo = await createSignedUpCustomer("thabo@example.test");
    ok(await (await import("@/app/(app)/admin/payments/actions")).recordPayment({ requestId: key(), customerAccountId: thabo.account.id, method: "ZAPPER", amount: "100", externalRef: "Z-1", note: "" }));
    ok(await moneyActions.recordCashEvent(event({ kind: "ZAPPER_SETTLEMENT", amount: "100.00", fee: "2.00", fromSource: "", expenseCode: "", description: "Zapper payout" })));
    expect(await balance(ACCOUNT.ZAPPER_CLEARING)).toBe(0);
    expect(await balance(ACCOUNT.PAYMENT_FEES)).toBe(2_00);
    expect(await balance(ACCOUNT.BANK)).toBe(98_00);
  });

  it("enforces each kind's rules and refuses a future date", async () => {
    expect((await moneyActions.recordCashEvent(event({ expenseCode: "" }))).ok).toBe(false);
    expect((await moneyActions.recordCashEvent(event({ expenseCode: "4000" }))).ok).toBe(false);
    expect((await moneyActions.recordCashEvent(event({ kind: "TRANSFER", fromSource: "BANK", toSource: "BANK", expenseCode: "" }))).ok).toBe(false);
    expect((await moneyActions.recordCashEvent(event({ kind: "SUPPLIER_PAYMENT", expenseCode: "", supplierId: "" }))).ok).toBe(false);
    expect((await moneyActions.recordCashEvent(event({ date: "2099-01-01" }))).ok).toBe(false);
    expect(await db.cashEvent.count()).toBe(0);
    expect((await moneyService.getCashEventFormData()).suppliers).toEqual([{ id: shop.supplierId, name: "Makro" }]);
  });
});

describe("journal and reversals", () => {
  it("shows an entry with account names, debits first, and its total", async () => {
    const { entryId } = ok(await moneyActions.recordCashEvent({ requestId: key(), kind: "EXPENSE", amount: 45_00, fee: 0, fromSource: "CASH_BOX", toSource: null, expenseCode: 5300, supplierId: null, description: "Uber", date: TEST_TODAY }));
    const entry = (await accountingService.getEntry(entryId))!;
    expect(entry.lines.map((line) => [line.code, line.accountName, line.debitCents, line.creditCents])).toEqual([
      [5300, "Transport", 45_00, 0],
      [1000, "Cash box", 0, 45_00],
    ]);
    expect(entry).toMatchObject({ totalCents: 45_00, reversalBlockedBy: null, reversalOf: null, reversedBy: null, sourceHref: null });
    const { entries, total } = await accountingService.getJournal(50);
    expect(total).toBe(entries.length);
    expect(entries[0]).toMatchObject({ id: entryId, totalCents: 45_00, reversed: false });
  });

  it("reverses a money entry once, with a reason, and links both ways", async () => {
    const { entryId } = ok(await moneyActions.recordCashEvent({ requestId: key(), kind: "EXPENSE", amount: 45_00, fee: 0, fromSource: "CASH_BOX", toSource: null, expenseCode: 5300, supplierId: null, description: "Uber", date: TEST_TODAY }));
    expect((await accountingActions.reverseJournalEntry({ entryId, reason: " " })).ok).toBe(false);
    const { reversalId } = ok(await accountingActions.reverseJournalEntry({ entryId, reason: "Entered twice" }));
    expect(await balance(ACCOUNT.TRANSPORT)).toBe(0);

    const original = (await accountingService.getEntry(entryId))!;
    const reversal = (await accountingService.getEntry(reversalId))!;
    expect(original.reversedBy?.id).toBe(reversalId);
    expect(original.reversalBlockedBy).toBe("This entry has already been reversed.");
    expect(reversal.reversalOf).toEqual({ id: entryId, sequence: original.sequence });
    expect(reversal.reason).toBe("Entered twice");
    expect((await accountingActions.reverseJournalEntry({ entryId, reason: "Again" })).ok).toBe(false);
    expect((await accountingActions.reverseJournalEntry({ entryId: reversalId, reason: "Undo" })).ok).toBe(false);
    expect((await auditActions()).filter((action) => action === "ENTRY_REVERSED")).toHaveLength(1);
  });

  it("will not reverse an entry that moved stock: the books and the fridge would disagree", async () => {
    const { entryId, saleId } = ok(await salesActions.recordManualSale({ requestId: key(), quoteVersion: shop.quoteVersion, customerAccountId: null, paidWith: "CASH", items: [{ productId: shop.cola.id, quantity: 1 }] }));
    const entry = (await accountingService.getEntry(entryId))!;
    expect(entry.sourceHref).toBe(`/admin/sales/${saleId}`);
    expect(entry.reversalBlockedBy).toContain("Stock moved with this entry");
    const result = await accountingActions.reverseJournalEntry({ entryId, reason: "Mistake" });
    expect(result.ok).toBe(false);
    expect(await db.journalEntry.count({ where: { eventType: "REVERSAL" } })).toBe(0);
    await expectInStep();
  });

  it("reversing a verified payment puts the customer back in debt, with their name on the lines", async () => {
    const thabo = await createSignedUpCustomer("thabo@example.test", 100_00);
    ok(await salesActions.recordManualSale({ requestId: key(), quoteVersion: shop.quoteVersion, customerAccountId: thabo.account.id, paidWith: "ACCOUNT", items: [{ productId: shop.cola.id, quantity: 1 }] }));
    const paid = ok(await (await import("@/app/(app)/admin/payments/actions")).recordPayment({ requestId: key(), customerAccountId: thabo.account.id, method: "CASH", amount: 25_00, externalRef: null, note: null }));
    const entry = (await accountingService.getEntry(paid.entryId))!;
    expect(entry.lines.find((line) => line.code === 1100)?.customerName).toBe("thabo");
    ok(await accountingActions.reverseJournalEntry({ entryId: paid.entryId, reason: "Cash was never handed over" }));
    expect((await customersService.getCustomer(thabo.account.id))?.position).toMatchObject({ receivableCents: 25_00, prepaidCents: 0 });
  });
});

describe("settings", () => {
  it("saves payment instructions and audits which ones changed, not their text", async () => {
    ok(await settingsActions.updateSettings({ eftInstructions: "FNB 123, ref your name", cashInstructions: "", zapperInstructions: "" }));
    expect(await settingsService.getSettings()).toEqual({ eftInstructions: "FNB 123, ref your name", cashInstructions: "", zapperInstructions: "" });
    const audit = await db.auditEvent.findFirstOrThrow({ where: { action: "SETTINGS_CHANGED" } });
    expect(audit.metadata).toEqual({ eft: true, cash: false, zapper: false });
    expect(JSON.stringify(audit)).not.toContain("FNB");
    expect((await settingsActions.updateSettings({ eftInstructions: "x".repeat(1001), cashInstructions: "", zapperInstructions: "" })).ok).toBe(false);
  });
});

describe("correction requests and the payments queue", () => {
  it("a request is closed once with a note, and moves no money", async () => {
    const thabo = await createSignedUpCustomer("thabo@example.test");
    const request = await db.correctionRequest.create({ data: { customerAccountId: thabo.account.id, message: "I was charged twice" } });
    expect((await customersService.getCorrectionRequests("OPEN", 20)).requests).toMatchObject([{ id: request.id, customerName: "thabo", status: "OPEN" }]);

    const entries = await db.journalEntry.count();
    expect((await customersActions.resolveCorrectionRequest({ requestId: request.id, outcome: "RESOLVED", resolution: "" })).ok).toBe(false);
    ok(await customersActions.resolveCorrectionRequest({ requestId: request.id, outcome: "RESOLVED", resolution: "Returned one item" }));
    expect((await customersActions.resolveCorrectionRequest({ requestId: request.id, outcome: "DECLINED", resolution: "No" })).ok).toBe(false);
    expect(await db.correctionRequest.findUniqueOrThrow({ where: { id: request.id } })).toMatchObject({ status: "RESOLVED", resolution: "Returned one item", resolvedById: admin.user.id });
    expect(await db.journalEntry.count()).toBe(entries);
    expect((await customersService.getCorrectionRequests("OPEN", 20)).total).toBe(0);
    expect((await customersService.getCorrectionRequests("CLOSED", 20)).total).toBe(1);
  });

  it("the queue names the customer and flags look-alike claims (A21)", async () => {
    const thabo = await createSignedUpCustomer("thabo@example.test");
    signInAs(thabo.user);
    const claim = () => customerActions.submitPaymentClaim({ requestId: key(), method: "EFT", amount: 100_00, reference: null, paidOn: TEST_TODAY, note: null });
    ok(await claim());
    ok(await claim());
    signInAs(admin.user);
    const { claims, total } = await paymentsService.listPendingClaims(20);
    expect(total).toBe(2);
    expect(claims.map((row) => [row.customerName, row.lookAlikes])).toEqual([["thabo", 1], ["thabo", 1]]);
  });
});
