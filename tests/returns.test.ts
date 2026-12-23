import { beforeEach, describe, expect, it } from "vitest";
import { autocommit } from "@/lib/server/tx";
import { ACCOUNT } from "@/lib/shared/chart-of-accounts";
import { accountBalances, accountingEquation } from "@/app/(app)/admin/accounting/_data/ledger.engine";
import { customerPosition } from "@/app/(app)/admin/accounting/_data/subledger.engine";
import { recordReturn } from "@/app/(app)/admin/sales/_data/returns.engine";
import { recordSale } from "@/app/(app)/admin/sales/_data/sales.engine";
import type { RecordReturnInput, SaleDto } from "@/app/(app)/admin/sales/_data/sales.types";
import { reconcilePositions } from "@/app/(app)/admin/stock/_data/inventory.engine";
import { ACTOR, TEST_TODAY, createCustomer, db, freshDatabase } from "./helpers/db";
import { key, stockedShop } from "./helpers/shop";

// Phase 4: returns — A15 (partial return, duplicate refund bounded, original cost).

let shop: Awaited<ReturnType<typeof stockedShop>>;
let customerId: string;
let sold: SaleDto;

beforeEach(async () => {
  await freshDatabase();
  shop = await stockedShop();
  customerId = (await createCustomer("c@example.test", 200_00)).id;
  sold = (
    await recordSale({ idempotencyKey: key(), actorId: ACTOR, channel: "SELF_SERVICE", customerAccountId: customerId, items: [{ productId: shop.cola.id, quantity: 3 }], quoteVersion: shop.quoteVersion, paidDirectMethod: null, effectiveDate: TEST_TODAY })
  ).sale;
});

function ret(overrides: Partial<RecordReturnInput> = {}): RecordReturnInput {
  return {
    idempotencyKey: key(),
    actorId: ACTOR,
    saleId: sold.id,
    lines: [{ saleLineId: sold.lines[0]!.id, quantity: 1, restocked: true }],
    reason: "Wrong flavour",
    refundTo: "ACCOUNT",
    effectiveDate: TEST_TODAY,
    ...overrides,
  };
}

async function balanceOf(code: number) {
  return (await accountBalances(autocommit(), TEST_TODAY)).find((row) => row.code === code)!.balanceCents;
}

describe("recordReturn", () => {
  it("restocks at the original cost, credits the account, normalises, and the duplicate is bounded (A15)", async () => {
    // Make today's average cost different from the original 20.00.
    await db.product.update({ where: { id: shop.chips.id }, data: { active: true } });
    expect(await customerPosition(autocommit(), customerId)).toMatchObject({ receivableCents: 75_00 });

    const input = ret();
    const first = await recordReturn(input);
    expect(first.ret.lines[0]).toMatchObject({ quantity: 1, amountCents: 25_00, costCents: 20_00, restocked: true });
    expect(first.entry.lines.map((line) => `${line.code}:${line.debitCents}:${line.creditCents}`).sort()).toEqual(["1100:0:2500", "1200:2000:0", "4090:2500:0", "5000:0:2000"]);
    expect(first.offset).toBeNull(); // A stays ≥ 0: 75 − 25 = 50
    expect(await customerPosition(autocommit(), customerId)).toMatchObject({ receivableCents: 50_00, prepaidCents: 0 });
    expect(await db.stockPosition.findUniqueOrThrow({ where: { productId: shop.cola.id } })).toMatchObject({ quantity: 8, valueCents: 160_00 });

    const again = await recordReturn(input);
    expect(again.replayed).toBe(true);
    expect(await db.saleReturn.count()).toBe(1);

    await expect(recordReturn(ret({ lines: [{ saleLineId: sold.lines[0]!.id, quantity: 3, restocked: true }] }))).rejects.toThrow(/Only 2/);
    const rest = await recordReturn(ret({ lines: [{ saleLineId: sold.lines[0]!.id, quantity: 2, restocked: true }] }));
    expect(rest.ret.lines[0]!.costCents).toBe(40_00);
    await expect(recordReturn(ret())).rejects.toThrow(/fully returned/);
    expect(await db.saleReturnLine.aggregate({ _sum: { quantity: true, costCents: true, amountCents: true } })).toMatchObject({ _sum: { quantity: 3, costCents: 60_00, amountCents: 75_00 } });
    expect(await customerPosition(autocommit(), customerId)).toMatchObject({ receivableCents: 0, prepaidCents: 0 });
    expect(await balanceOf(ACCOUNT.SALES_RETURNS)).toBe(75_00);
    expect(await reconcilePositions(autocommit())).toEqual([]);
    const equation = accountingEquation(await accountBalances(autocommit(), TEST_TODAY));
    expect(equation.assetsCents).toBe(equation.liabilitiesCents + equation.equityCents);
  });

  it("an unsaleable return posts the explicit loss and does not restock", async () => {
    const result = await recordReturn(ret({ lines: [{ saleLineId: sold.lines[0]!.id, quantity: 1, restocked: false }], refundTo: "CASH_BOX" }));
    expect(result.entry.lines.map((line) => `${line.code}:${line.debitCents}:${line.creditCents}`).sort()).toEqual(["1000:0:2500", "4090:2500:0", "5000:0:2000", "5100:2000:0"]);
    expect(await db.stockPosition.findUniqueOrThrow({ where: { productId: shop.cola.id } })).toMatchObject({ quantity: 7 });
    expect(await balanceOf(ACCOUNT.STOCK_LOSSES)).toBe(20_00);
    expect(await customerPosition(autocommit(), customerId)).toMatchObject({ receivableCents: 75_00 }); // refunded in cash, tab untouched
  });

  it("a return after the sale was paid turns the credit into prepaid via the offset", async () => {
    await db.journalEntry.create({
      data: {
        eventType: "PAYMENT_VERIFIED", sourceType: "t", sourceId: "pay", idempotencyKey: "pay", effectiveDate: new Date("2026-12-15T00:00:00Z"), actorId: ACTOR, description: "paid",
        periodId: (await db.period.findFirstOrThrow()).id,
        lines: { create: [
          { accountId: (await db.ledgerAccount.findUniqueOrThrow({ where: { code: 1000 } })).id, debitCents: 75_00 },
          { accountId: (await db.ledgerAccount.findUniqueOrThrow({ where: { code: 1100 } })).id, creditCents: 75_00, customerAccountId: customerId },
        ] },
      },
    });
    const result = await recordReturn(ret());
    expect(result.offset).not.toBeNull();
    expect(await customerPosition(autocommit(), customerId)).toMatchObject({ receivableCents: 0, prepaidCents: 25_00 });
  });

  it("rejects bad lines, a walk-up refund to account, and needs a reason", async () => {
    await expect(recordReturn(ret({ reason: " " }))).rejects.toThrow(/why/);
    await expect(recordReturn(ret({ lines: [] }))).rejects.toThrow(/at least one/);
    await expect(recordReturn(ret({ lines: [{ saleLineId: "nope", quantity: 1, restocked: true }] }))).rejects.toThrow(/not part of this sale/);
    await expect(recordReturn(ret({ lines: [{ saleLineId: sold.lines[0]!.id, quantity: 0, restocked: true }] }))).rejects.toThrow(/above zero/);
    await expect(recordReturn(ret({ saleId: "nope" }))).rejects.toThrow(/does not exist/);
    const walkUp = (await recordSale({ idempotencyKey: key(), actorId: ACTOR, channel: "ADMIN", customerAccountId: null, items: [{ productId: shop.cola.id, quantity: 1 }], quoteVersion: shop.quoteVersion, paidDirectMethod: "CASH", effectiveDate: TEST_TODAY })).sale;
    await expect(recordReturn(ret({ saleId: walkUp.id, lines: [{ saleLineId: walkUp.lines[0]!.id, quantity: 1, restocked: true }] }))).rejects.toThrow(/no account/);
    expect(await db.saleReturn.count()).toBe(0);
  });
});
