import { beforeEach, describe, expect, it } from "vitest";
import { DomainError } from "@/lib/server/domain-error";
import { autocommit } from "@/lib/server/tx";
import { ACCOUNT } from "@/lib/shared/chart-of-accounts";
import { accountBalances, accountingEquation } from "@/app/(app)/admin/accounting/_data/ledger.engine";
import { customerPosition } from "@/app/(app)/admin/accounting/_data/subledger.engine";
import { recordSale } from "@/app/(app)/admin/sales/_data/sales.engine";
import type { RecordSaleInput } from "@/app/(app)/admin/sales/_data/sales.types";
import { reconcilePositions } from "@/app/(app)/admin/stock/_data/inventory.engine";
import { ACTOR, TEST_TODAY, createCustomer, db, freshDatabase } from "./helpers/db";
import { key, stockedShop } from "./helpers/shop";

// Phase 4: the sale flow — A03, A09, A10, A11, A20 and the direct paid sale.

let shop: Awaited<ReturnType<typeof stockedShop>>;

beforeEach(async () => {
  await freshDatabase();
  shop = await stockedShop();
});

function sale(overrides: Partial<RecordSaleInput> & { customerAccountId: string | null }): RecordSaleInput {
  return {
    idempotencyKey: key(),
    actorId: ACTOR,
    channel: "SELF_SERVICE",
    items: [{ productId: shop.cola.id, quantity: 1 }],
    quoteVersion: shop.quoteVersion,
    paidDirectMethod: null,
    effectiveDate: TEST_TODAY,
    ...overrides,
  };
}

async function counts() {
  return {
    sales: await db.sale.count(),
    movements: await db.stockMovement.count({ where: { type: "SALE" } }),
    entries: await db.journalEntry.count({ where: { eventType: "SALE" } }),
  };
}

async function balanceOf(code: number) {
  return (await accountBalances(autocommit(), TEST_TODAY)).find((row) => row.code === code)!.balanceCents;
}

describe("recordSale", () => {
  it("writes the sale, lines, movements, positions and one journal entry, allocating prepaid then tab", async () => {
    const customer = await createCustomer("c@example.test", 100_00);
    const { sale: created, entry, replayed } = await recordSale(
      sale({ customerAccountId: customer.id, items: [{ productId: shop.cola.id, quantity: 2 }, { productId: shop.chips.id, quantity: 1 }] }),
    );
    expect(replayed).toBe(false);
    expect(created).toMatchObject({ totalCents: 62_00, costCents: 48_00, prepaidAppliedCents: 0, receivableCents: 62_00, paidDirectCents: 0 });
    expect(created.lines.map((line) => [line.nameSnapshot, line.quantity, line.unitPriceCents, line.costCents]).sort()).toEqual([
      ["Test product 1 unit", 1, 12_00, 8_00],
      ["Test product 1 unit", 2, 25_00, 40_00],
    ]);
    expect(entry.lines.map((line) => `${line.code}:${line.debitCents}:${line.creditCents}`).sort()).toEqual(["1100:6200:0", "1200:0:4800", "4000:0:6200", "5000:4800:0"]);
    expect(await customerPosition(autocommit(), customer.id)).toMatchObject({ receivableCents: 62_00, prepaidCents: 0 });
    expect(await db.stockPosition.findUniqueOrThrow({ where: { productId: shop.cola.id } })).toMatchObject({ quantity: 8, valueCents: 160_00 });
    expect(await reconcilePositions(autocommit())).toEqual([]);
    const equation = accountingEquation(await accountBalances(autocommit(), TEST_TODAY));
    expect(equation.assetsCents).toBe(equation.liabilitiesCents + equation.equityCents);
  });

  it("a walk-up direct paid sale is ONE entry with no subledger lines", async () => {
    const { sale: created, entry } = await recordSale(sale({ customerAccountId: null, channel: "ADMIN", paidDirectMethod: "CASH" }));
    expect(created).toMatchObject({ customerAccountId: null, paidDirectCents: 25_00, paidDirectMethod: "CASH", receivableCents: 0 });
    expect(entry.lines.map((line) => `${line.code}:${line.debitCents}:${line.creditCents}`).sort()).toEqual(["1000:2500:0", "1200:0:2000", "4000:0:2500", "5000:2000:0"]);
    expect(entry.lines.every((line) => line.customerAccountId === null)).toBe(true);
    expect(await balanceOf(ACCOUNT.SALES_REVENUE)).toBe(25_00);
  });

  it("refuses a disabled account and a walk-up sale that is not paid now", async () => {
    const customer = await createCustomer("c@example.test", 100_00);
    await db.customerAccount.update({ where: { id: customer.id }, data: { status: "DISABLED" } });
    await expect(recordSale(sale({ customerAccountId: customer.id }))).rejects.toThrow(/disabled/);
    await expect(recordSale(sale({ customerAccountId: null }))).rejects.toThrow(/must be paid now/);
    expect(await counts()).toEqual({ sales: 0, movements: 0, entries: 0 });
  });
});

describe("A20 — bad input is rejected safely", () => {
  it("stale quote, bad quantities, unknown products, bad keys: nothing posted", async () => {
    const customer = await createCustomer("c@example.test", 1000_00);
    const cases: [Partial<RecordSaleInput>, RegExp][] = [
      [{ quoteVersion: "stale" }, /Prices have changed/],
      [{ items: [{ productId: shop.cola.id, quantity: 0 }] }, /Quantities/],
      [{ items: [{ productId: shop.cola.id, quantity: -1 }] }, /Quantities/],
      [{ items: [{ productId: shop.cola.id, quantity: 1.5 }] }, /Quantities/],
      [{ items: [{ productId: shop.cola.id, quantity: 1000 }] }, /Quantities/],
      [{ items: [] }, /empty/],
      [{ items: [{ productId: "not-a-product", quantity: 1 }] }, /no longer on sale/],
      [{ idempotencyKey: "not-a-uuid" }, /request id/],
      [{ effectiveDate: "yesterday" }, /Invalid date/],
      [{ items: [{ productId: shop.cola.id, quantity: 11 }] }, /Only 10/],
    ];
    for (const [overrides, message] of cases) {
      await expect(recordSale(sale({ customerAccountId: customer.id, ...overrides })), JSON.stringify(overrides)).rejects.toThrow(message);
    }
    await db.product.update({ where: { id: shop.cola.id }, data: { priceCents: 26_00 } });
    await expect(recordSale(sale({ customerAccountId: customer.id }))).rejects.toThrow(DomainError);
    expect(await counts()).toEqual({ sales: 0, movements: 0, entries: 0 });
    expect(await db.stockPosition.findUniqueOrThrow({ where: { productId: shop.cola.id } })).toMatchObject({ quantity: 10 });
  });
});

describe("A03 — failure midway rolls everything back", () => {
  it("leaves no sale, movement, position change or journal entry", async () => {
    const customer = await createCustomer("c@example.test", 100_00);
    const before = await db.stockPosition.findUniqueOrThrow({ where: { productId: shop.cola.id } });
    await expect(
      recordSale(sale({ customerAccountId: customer.id }), {
        afterStockWrite: async () => {
          throw new Error("disk on fire");
        },
      }),
    ).rejects.toThrow("disk on fire");
    expect(await counts()).toEqual({ sales: 0, movements: 0, entries: 0 });
    expect(await db.stockPosition.findUniqueOrThrow({ where: { productId: shop.cola.id } })).toMatchObject({ quantity: before.quantity, valueCents: before.valueCents, version: before.version });
    expect(await customerPosition(autocommit(), customer.id)).toMatchObject({ receivableCents: 0 });
  });
});

describe("A09 — idempotent checkout", () => {
  it("the same key + actor + payload returns the original; anything else is a conflict", async () => {
    const customer = await createCustomer("c@example.test", 100_00);
    const input = sale({ customerAccountId: customer.id });
    const first = await recordSale(input);
    const again = await recordSale(input);
    expect(again.replayed).toBe(true);
    expect(again.sale.id).toBe(first.sale.id);
    expect(again.entry.id).toBe(first.entry.id);
    expect(await counts()).toEqual({ sales: 1, movements: 1, entries: 1 });
    expect(await db.stockPosition.findUniqueOrThrow({ where: { productId: shop.cola.id } })).toMatchObject({ quantity: 9 });

    await expect(recordSale({ ...input, items: [{ productId: shop.cola.id, quantity: 2 }] })).rejects.toThrow(/already used/);
    await expect(recordSale({ ...input, actorId: "someone-else" })).rejects.toThrow(/already used/);
    expect(await counts()).toEqual({ sales: 1, movements: 1, entries: 1 });
  });

  it("parallel retries with the same key produce exactly one sale", async () => {
    const customer = await createCustomer("c@example.test", 100_00);
    const input = sale({ customerAccountId: customer.id });
    const results = await Promise.allSettled([recordSale(input), recordSale(input), recordSale(input)]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(3);
    expect(await counts()).toEqual({ sales: 1, movements: 1, entries: 1 });
  });
});

describe("A10 — two customers, one unit left", () => {
  it("exactly one succeeds on truly concurrent connections", async () => {
    const one = await createCustomer("one@example.test", 100_00);
    const two = await createCustomer("two@example.test", 100_00);
    await db.product.update({ where: { id: shop.cola.id }, data: { active: false } });
    const last = await db.product.create({ data: { sku: "LAST", name: "Last one", size: "1", category: "SNACKS", priceCents: 10_00, active: true } });
    await db.stockPosition.create({ data: { productId: last.id, quantity: 1, valueCents: 5_00, version: 1 } });
    await db.stockMovement.create({ data: { productId: last.id, type: "RECEIPT", quantityDelta: 1, valueDeltaCents: 5_00, sourceType: "test", sourceId: "x", actorId: ACTOR, effectiveDate: new Date("2026-12-15T00:00:00Z") } });
    const version = (await import("./helpers/shop")).quoteVersion;
    const quote = await version();

    const results = await Promise.allSettled([
      recordSale(sale({ customerAccountId: one.id, items: [{ productId: last.id, quantity: 1 }], quoteVersion: quote })),
      recordSale(sale({ customerAccountId: two.id, items: [{ productId: last.id, quantity: 1 }], quoteVersion: quote })),
    ]);
    const ok = results.filter((result) => result.status === "fulfilled");
    const failed = results.filter((result) => result.status === "rejected") as PromiseRejectedResult[];
    expect(ok).toHaveLength(1);
    expect(failed).toHaveLength(1);
    expect(String(failed[0]!.reason.message)).toMatch(/out of stock/);
    expect(await db.stockPosition.findUniqueOrThrow({ where: { productId: last.id } })).toMatchObject({ quantity: 0, valueCents: 0 });
    expect(await db.sale.count()).toBe(1);
    expect(await reconcilePositions(autocommit())).toEqual([]);
  });
});

describe("A11 — simultaneous purchases near the credit limit", () => {
  it("never lets the tab pass the limit, with two and with four concurrent buyers", async () => {
    const customer = await createCustomer("c@example.test", 30_00);
    const two = await Promise.allSettled([
      recordSale(sale({ customerAccountId: customer.id })),
      recordSale(sale({ customerAccountId: customer.id })),
    ]);
    expect(two.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const rejected = two.find((result) => result.status === "rejected") as PromiseRejectedResult;
    expect(String(rejected.reason.message)).toMatch(/limit/);
    expect(await customerPosition(autocommit(), customer.id)).toMatchObject({ receivableCents: 25_00 });

    const other = await createCustomer("d@example.test", 30_00);
    const four = await Promise.allSettled(Array.from({ length: 4 }, () => recordSale(sale({ customerAccountId: other.id }))));
    expect(four.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const position = await customerPosition(autocommit(), other.id);
    expect(position.receivableCents).toBeLessThanOrEqual(30_00);
    expect(position.receivableCents).toBe(25_00);
    expect(await db.sale.count()).toBe(2);
    expect(await reconcilePositions(autocommit())).toEqual([]);
  });
});
