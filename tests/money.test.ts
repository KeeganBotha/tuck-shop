import { beforeEach, describe, expect, it } from "vitest";
import { autocommit } from "@/lib/server/tx";
import { ACCOUNT } from "@/lib/shared/chart-of-accounts";
import { accountBalances, accountingEquation } from "@/app/(app)/admin/accounting/_data/ledger.engine";
import { recordCashEvent } from "@/app/(app)/admin/money/_data/money.engine";
import type { RecordCashEventInput } from "@/app/(app)/admin/money/_data/money.types";
import { recordDirectPayment } from "@/app/(app)/admin/payments/_data/payments.engine";
import { ACTOR, TEST_TODAY, createCustomer, db, freshDatabase } from "./helpers/db";
import { key } from "./helpers/shop";

// Phase 4: cash events — A08 and the posting-matrix rows for every kind.

beforeEach(async () => {
  await freshDatabase();
});

function event(overrides: Partial<RecordCashEventInput> & { kind: RecordCashEventInput["kind"] }): RecordCashEventInput {
  return {
    idempotencyKey: key(),
    actorId: ACTOR,
    amountCents: 100_00,
    feeCents: 0,
    fromSource: null,
    toSource: null,
    expenseCode: null,
    supplierId: null,
    description: "test",
    effectiveDate: TEST_TODAY,
    ...overrides,
  };
}

async function balanceOf(code: number) {
  return (await accountBalances(autocommit(), TEST_TODAY)).find((row) => row.code === code)!.balanceCents;
}

const sides = (entry: { lines: { code: number; debitCents: number; creditCents: number }[] }) =>
  entry.lines.map((line) => `${line.code}:${line.debitCents}:${line.creditCents}`).sort();

describe("A08 — Zapper settlement", () => {
  it("gross 100, fee 2, net 98: 1020 back to zero, 5200 = 2, 1010 + 98", async () => {
    const customer = await createCustomer("c@example.test", 0);
    await recordDirectPayment({ idempotencyKey: key(), customerAccountId: customer.id, actorId: ACTOR, method: "ZAPPER", amountCents: 100_00, externalRef: "ZAP-1", note: null, effectiveDate: TEST_TODAY });
    expect(await balanceOf(ACCOUNT.ZAPPER_CLEARING)).toBe(100_00);

    const { entry } = await recordCashEvent(event({ kind: "ZAPPER_SETTLEMENT", amountCents: 100_00, feeCents: 2_00, description: "Zapper payout 15 Dec" }));
    expect(sides(entry)).toEqual(["1010:9800:0", "1020:0:10000", "5200:200:0"]);
    expect(await balanceOf(ACCOUNT.ZAPPER_CLEARING)).toBe(0);
    expect(await balanceOf(ACCOUNT.PAYMENT_FEES)).toBe(2_00);
    expect(await balanceOf(ACCOUNT.BANK)).toBe(98_00);
    await expect(recordCashEvent(event({ kind: "ZAPPER_SETTLEMENT", amountCents: 100, feeCents: 100 }))).rejects.toThrow(/less than the gross/);
  });
});

describe("every kind posts its matrix row", () => {
  it("contribution, drawing, expense, supplier payment, transfer", async () => {
    const supplier = await db.supplier.create({ data: { name: "Makro" } });
    const contribution = await recordCashEvent(event({ kind: "OWNER_CONTRIBUTION", amountCents: 1000_00, toSource: "CASH_BOX" }));
    expect(sides(contribution.entry)).toEqual(["1000:100000:0", "3000:0:100000"]);
    const transfer = await recordCashEvent(event({ kind: "TRANSFER", amountCents: 400_00, fromSource: "CASH_BOX", toSource: "BANK" }));
    expect(sides(transfer.entry)).toEqual(["1000:0:40000", "1010:40000:0"]);
    const expense = await recordCashEvent(event({ kind: "EXPENSE", amountCents: 50_00, fromSource: "BANK", expenseCode: 5300, description: "Uber to Makro" }));
    expect(sides(expense.entry)).toEqual(["1010:0:5000", "5300:5000:0"]);
    const onCredit = await recordCashEvent(event({ kind: "EXPENSE", amountCents: 30_00, fromSource: "PAYABLE", expenseCode: 5400, description: "Fridge repair on account" }));
    expect(sides(onCredit.entry)).toEqual(["2000:0:3000", "5400:3000:0"]);
    const paySupplier = await recordCashEvent(event({ kind: "SUPPLIER_PAYMENT", amountCents: 30_00, fromSource: "BANK", supplierId: supplier.id }));
    expect(sides(paySupplier.entry)).toEqual(["1010:0:3000", "2000:3000:0"]);
    const drawing = await recordCashEvent(event({ kind: "OWNER_DRAWING", amountCents: 100_00, fromSource: "CASH_BOX" }));
    expect(sides(drawing.entry)).toEqual(["1000:0:10000", "3200:10000:0"]);

    expect(await balanceOf(ACCOUNT.CASH_BOX)).toBe(500_00);
    expect(await balanceOf(ACCOUNT.BANK)).toBe(320_00);
    expect(await balanceOf(ACCOUNT.ACCOUNTS_PAYABLE)).toBe(0);
    expect(await balanceOf(ACCOUNT.OWNER_DRAWINGS)).toBe(100_00);
    expect(await db.cashEvent.count()).toBe(6);
    const equation = accountingEquation(await accountBalances(autocommit(), TEST_TODAY));
    expect(equation.assetsCents).toBe(equation.liabilitiesCents + equation.equityCents);
    expect(equation.equityCents).toBe(1000_00 - 100_00 - 80_00);
  });

  it("rejects the wrong sources and missing details, and replays by key", async () => {
    await expect(recordCashEvent(event({ kind: "OWNER_CONTRIBUTION", toSource: "PAYABLE" }))).rejects.toThrow(/Paid into/);
    await expect(recordCashEvent(event({ kind: "TRANSFER", fromSource: "BANK", toSource: "BANK" }))).rejects.toThrow(/two different/);
    await expect(recordCashEvent(event({ kind: "EXPENSE", fromSource: "BANK", expenseCode: 5000 }))).rejects.toThrow(/expense account/);
    await expect(recordCashEvent(event({ kind: "SUPPLIER_PAYMENT", fromSource: "BANK" }))).rejects.toThrow(/supplier/);
    await expect(recordCashEvent(event({ kind: "SUPPLIER_PAYMENT", fromSource: "BANK", supplierId: "nope" }))).rejects.toThrow(/does not exist/);
    await expect(recordCashEvent(event({ kind: "OWNER_DRAWING", fromSource: "CASH_BOX", description: " " }))).rejects.toThrow(/Describe/);
    await expect(recordCashEvent(event({ kind: "OWNER_DRAWING", fromSource: "CASH_BOX", amountCents: 0 }))).rejects.toThrow(/amount/);
    expect(await db.cashEvent.count()).toBe(0);

    const input = event({ kind: "OWNER_CONTRIBUTION", toSource: "BANK" });
    const first = await recordCashEvent(input);
    const again = await recordCashEvent(input);
    expect(again.replayed).toBe(true);
    expect(again.entry.id).toBe(first.entry.id);
    await expect(recordCashEvent({ ...input, amountCents: 1 })).rejects.toThrow(/already used/);
    expect(await db.cashEvent.count()).toBe(1);
  });
});
