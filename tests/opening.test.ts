import { beforeEach, describe, expect, it } from "vitest";
import { autocommit } from "@/lib/server/tx";
import { ACCOUNT } from "@/lib/shared/chart-of-accounts";
import { accountBalances, accountingEquation } from "@/app/(app)/admin/accounting/_data/ledger.engine";
import { customerPosition } from "@/app/(app)/admin/accounting/_data/subledger.engine";
import { previewOpening, recordOpeningBalances, type OpeningBalancesInput } from "@/app/(app)/admin/opening/_data/opening.engine";
import { recordSale } from "@/app/(app)/admin/sales/_data/sales.engine";
import { reconcilePositions } from "@/app/(app)/admin/stock/_data/inventory.engine";
import { TEST_TODAY, createCustomer, createProduct, db, freshDatabase } from "./helpers/db";
import { key, quoteVersion } from "./helpers/shop";

// Phase 4: opening balances — A18 (run twice: second rejected, no duplicates).

let debtorId: string;
let prepaidId: string;
let colaId: string;

beforeEach(async () => {
  await freshDatabase();
  debtorId = (await createCustomer("debtor@example.test", 100_00)).id;
  prepaidId = (await createCustomer("prepaid@example.test", 0)).id;
  colaId = (await createProduct("COLA", 25_00)).id;
});

function input(overrides: Partial<OpeningBalancesInput> = {}): OpeningBalancesInput {
  return {
    idempotencyKey: key(),
    approvedById: "owner",
    asOfDate: "2026-12-01",
    cashBoxCents: 300_00,
    bankCents: 1200_00,
    zapperClearingCents: 50_00,
    equipmentCents: 2500_00,
    payablesCents: 400_00,
    customers: [
      { customerAccountId: debtorId, receivableCents: 45_00, prepaidCents: 0 },
      { customerAccountId: prepaidId, receivableCents: 0, prepaidCents: 80_00 },
    ],
    stock: [{ productId: colaId, quantity: 12, unitCostCents: 20_00 }],
    approvedCapitalCents: 300_00 + 1200_00 + 50_00 + 2500_00 + 240_00 + 45_00 - 400_00 - 80_00,
    ...overrides,
  };
}

describe("previewOpening", () => {
  it("computes the capital plug and refuses a customer who both owes and has credit", () => {
    const preview = previewOpening(input());
    expect(preview).toMatchObject({ assetsCents: 4335_00, liabilitiesCents: 480_00, capitalCents: 3855_00, stockValueCents: 240_00 });
    expect(() => previewOpening(input({ customers: [{ customerAccountId: debtorId, receivableCents: 1, prepaidCents: 1 }] }))).toThrow(/not both/);
    expect(() => previewOpening(input({ cashBoxCents: -1 }))).toThrow(/zero or more/);
    expect(previewOpening(input({ cashBoxCents: 0, bankCents: 0, zapperClearingCents: 0, equipmentCents: 0, stock: [], customers: [], payablesCents: 10_00 })).lines).toEqual([
      { code: ACCOUNT.ACCOUNTS_PAYABLE, creditCents: 10_00, customerAccountId: undefined },
      { code: ACCOUNT.OWNER_CAPITAL, debitCents: 10_00 },
    ]);
  });
});

describe("A18 — opening balances", () => {
  it("posts once, sets every balance, and a second run is rejected with no duplicates", async () => {
    const first = await recordOpeningBalances(input());
    expect(first.entry.eventType).toBe("OPENING");
    expect(first.opening.id).toBe("opening");

    const rows = await accountBalances(autocommit(), TEST_TODAY);
    const balance = (code: number) => rows.find((row) => row.code === code)!.balanceCents;
    expect(balance(ACCOUNT.CASH_BOX)).toBe(300_00);
    expect(balance(ACCOUNT.BANK)).toBe(1200_00);
    expect(balance(ACCOUNT.INVENTORY)).toBe(240_00);
    expect(balance(ACCOUNT.ACCOUNTS_RECEIVABLE)).toBe(45_00);
    expect(balance(ACCOUNT.CUSTOMER_PREPAYMENTS)).toBe(80_00);
    expect(balance(ACCOUNT.OWNER_CAPITAL)).toBe(3855_00);
    expect(balance(ACCOUNT.SALES_REVENUE)).toBe(0);
    const equation = accountingEquation(rows);
    expect(equation.assetsCents).toBe(equation.liabilitiesCents + equation.equityCents);
    expect(equation.currentEarningsCents).toBe(0);
    expect(await customerPosition(autocommit(), debtorId)).toMatchObject({ receivableCents: 45_00, balanceCents: -45_00 });
    expect(await customerPosition(autocommit(), prepaidId)).toMatchObject({ prepaidCents: 80_00 });
    expect(await db.stockPosition.findUniqueOrThrow({ where: { productId: colaId } })).toMatchObject({ quantity: 12, valueCents: 240_00 });
    expect(await reconcilePositions(autocommit())).toEqual([]);

    await expect(recordOpeningBalances(input())).rejects.toThrow(/already recorded as of 2026-12-01/);
    await expect(recordOpeningBalances(input({ idempotencyKey: first.opening.id === "opening" ? key() : key() }))).rejects.toThrow(/already recorded/);
    expect(await db.openingBalance.count()).toBe(1);
    expect(await db.journalEntry.count()).toBe(1);
    expect(await db.stockMovement.count()).toBe(1);

    // Trading continues normally from the opening stock.
    const sale = await recordSale({ idempotencyKey: key(), actorId: "owner", channel: "SELF_SERVICE", customerAccountId: prepaidId, items: [{ productId: colaId, quantity: 1 }], quoteVersion: await quoteVersion(), paidDirectMethod: null, effectiveDate: TEST_TODAY });
    expect(sale.sale.costCents).toBe(20_00);
    expect(sale.sale.prepaidAppliedCents).toBe(25_00);
  });

  it("requires the owner to approve the exact capital figure and a ledger with no entries yet", async () => {
    await expect(recordOpeningBalances(input({ approvedCapitalCents: 1 }))).rejects.toThrow(/works out to 385500 cents/);
    expect(await db.openingBalance.count()).toBe(0);
    await db.journalEntry.create({
      data: {
        eventType: "CASH_EVENT", sourceType: "t", sourceId: "x", idempotencyKey: "x", effectiveDate: new Date("2026-12-15T00:00:00Z"), actorId: "a", description: "prior",
        periodId: (await db.period.findFirstOrThrow()).id,
        lines: { create: [
          { accountId: (await db.ledgerAccount.findUniqueOrThrow({ where: { code: 1000 } })).id, debitCents: 100 },
          { accountId: (await db.ledgerAccount.findUniqueOrThrow({ where: { code: 3000 } })).id, creditCents: 100 },
        ] },
      },
    });
    await expect(recordOpeningBalances(input())).rejects.toThrow(/first entry/);
    expect(await db.stockMovement.count()).toBe(0);
  });
});
