import { beforeEach, describe, expect, it } from "vitest";
import { autocommit } from "@/lib/server/tx";
import { ACCOUNT } from "@/lib/shared/chart-of-accounts";
import { accountBalances, accountingEquation } from "@/app/(app)/admin/accounting/_data/ledger.engine";
import {
  applyCountShortage,
  applyCountSurplus,
  issueStock,
  receiveStock,
  reconcilePositions,
  recordLoss,
  recordOwnerWithdrawal,
  restockReturn,
} from "@/app/(app)/admin/stock/_data/inventory.engine";
import { returnCost } from "@/app/(app)/admin/stock/_data/costing";
import type { ReceiveStockInput } from "@/app/(app)/admin/stock/_data/inventory.types";
import { ACTOR, TEST_TODAY, createProduct, db, freshDatabase } from "./helpers/db";
import { inTx, nextKey, postCapital } from "./helpers/engine";

// Phase 3 (SPEC build plan): the inventory engine against the real database.
// A12, A13, A16, counts, returns at original cost, and the projection-vs-
// movements reconciliation.

let supplierId: string;

beforeEach(async () => {
  await freshDatabase();
  supplierId = (await db.supplier.create({ data: { name: "Makro" } })).id;
  await postCapital(100_000_00);
});

function receipt(overrides: Partial<ReceiveStockInput> & { lines: ReceiveStockInput["lines"] }): ReceiveStockInput {
  return {
    supplierId,
    invoiceRef: nextKey("INV"),
    receivedOn: TEST_TODAY,
    fundsSource: "CASH_BOX",
    directCostCents: 0,
    actorId: ACTOR,
    idempotencyKey: nextKey("receipt"),
    ...overrides,
  };
}

async function position(productId: string) {
  return db.stockPosition.findUniqueOrThrow({ where: { productId } });
}

async function balanceOf(code: number) {
  const rows = await accountBalances(autocommit(), TEST_TODAY);
  return rows.find((row) => row.code === code)!.balanceCents;
}

describe("receiveStock", () => {
  it("converts packs to units, lands direct costs by largest remainder, moves stock and posts Dr 1200 / Cr funds", async () => {
    const cola = await createProduct("COLA");
    const chips = await createProduct("CHIPS");
    const { receipt: created, entry } = await inTx((tx) =>
      receiveStock(tx, receipt({
        directCostCents: 10,
        lines: [
          { productId: cola.id, packs: 2, unitsPerPack: 12, lineCostCents: 100 },
          { productId: chips.id, packs: 1, unitsPerPack: 10, lineCostCents: 50 },
        ],
      })),
    );
    expect(created.totalCents).toBe(160);
    expect(created.lines.map((line) => [line.quantity, line.allocatedCostCents, line.landedCostCents])).toEqual([
      [24, 7, 107],
      [10, 3, 53],
    ]);
    expect(await position(cola.id)).toMatchObject({ quantity: 24, valueCents: 107 });
    expect(await position(chips.id)).toMatchObject({ quantity: 10, valueCents: 53 });
    expect(entry.lines.map((line) => `${line.code}:${line.debitCents}:${line.creditCents}`).sort()).toEqual(["1000:0:160", "1200:160:0"]);
    expect(await balanceOf(ACCOUNT.INVENTORY)).toBe(160);
    expect(await reconcilePositions(autocommit())).toEqual([]);
  });

  it("credits payable or owner capital by funds source", async () => {
    const cola = await createProduct("COLA");
    const onCredit = await inTx((tx) =>
      receiveStock(tx, receipt({ fundsSource: "PAYABLE", lines: [{ productId: cola.id, packs: 1, unitsPerPack: 6, lineCostCents: 600 }] })),
    );
    expect(onCredit.entry.lines.find((line) => line.creditCents > 0)!.code).toBe(ACCOUNT.ACCOUNTS_PAYABLE);
    const ownerPaid = await inTx((tx) =>
      receiveStock(tx, receipt({ fundsSource: "OWNER_PERSONAL", lines: [{ productId: cola.id, packs: 1, unitsPerPack: 6, lineCostCents: 600 }] })),
    );
    expect(ownerPaid.entry.lines.find((line) => line.creditCents > 0)!.code).toBe(ACCOUNT.OWNER_CAPITAL);
    expect(await balanceOf(ACCOUNT.ACCOUNTS_PAYABLE)).toBe(600);
  });

  it("is idempotent by key and refuses a repeated supplier invoice", async () => {
    const cola = await createProduct("COLA");
    const input = receipt({ invoiceRef: "INV-77", lines: [{ productId: cola.id, packs: 1, unitsPerPack: 6, lineCostCents: 600 }] });
    const first = await inTx((tx) => receiveStock(tx, input));
    const again = await inTx((tx) => receiveStock(tx, input));
    expect(again.receipt.id).toBe(first.receipt.id);
    expect(again.entry.id).toBe(first.entry.id);
    expect(await position(cola.id)).toMatchObject({ quantity: 6, valueCents: 600 });
    expect(await db.stockMovement.count()).toBe(1);
    await expect(
      inTx((tx) => receiveStock(tx, receipt({ invoiceRef: "INV-77", lines: [{ productId: cola.id, packs: 1, unitsPerPack: 6, lineCostCents: 600 }] }))),
    ).rejects.toThrow(/already recorded/);
  });

  it("rejects bad input and posts nothing", async () => {
    const cola = await createProduct("COLA");
    const line = { productId: cola.id, packs: 1, unitsPerPack: 6, lineCostCents: 600 };
    await expect(inTx((tx) => receiveStock(tx, receipt({ lines: [] })))).rejects.toThrow(/at least one line/);
    await expect(inTx((tx) => receiveStock(tx, receipt({ lines: [{ ...line, packs: 0 }] })))).rejects.toThrow(/Packs/);
    await expect(inTx((tx) => receiveStock(tx, receipt({ lines: [{ ...line, unitsPerPack: 1.5 }] })))).rejects.toThrow(/Units per pack/);
    await expect(inTx((tx) => receiveStock(tx, receipt({ lines: [line, line] })))).rejects.toThrow(/two lines/);
    await expect(inTx((tx) => receiveStock(tx, receipt({ lines: [{ ...line, lineCostCents: 0 }] })))).rejects.toThrow(/needs a cost/);
    await expect(inTx((tx) => receiveStock(tx, receipt({ supplierId: "nope", lines: [line] })))).rejects.toThrow(/supplier does not exist/);
    await expect(inTx((tx) => receiveStock(tx, receipt({ lines: [{ ...line, productId: "nope" }] })))).rejects.toThrow(/product does not exist/);
    expect(await db.stockReceipt.count()).toBe(0);
    expect(await db.stockMovement.count()).toBe(0);
    expect(await db.journalEntry.count()).toBe(1); // the capital only
  });
});

describe("A12 — uneven cents, issue everything", () => {
  it("conserves value exactly and ends at 0/0", async () => {
    const cola = await createProduct("COLA");
    await inTx((tx) => receiveStock(tx, receipt({ directCostCents: 10, lines: [{ productId: cola.id, packs: 1, unitsPerPack: 3, lineCostCents: 100 }] })));
    expect(await position(cola.id)).toMatchObject({ quantity: 3, valueCents: 110 });

    const costs: number[] = [];
    for (let unit = 0; unit < 3; unit += 1) {
      const [issue] = await inTx((tx) =>
        issueStock(tx, { items: [{ productId: cola.id, quantity: 1 }], type: "SALE", sourceType: "sale", sourceId: nextKey("s"), actorId: ACTOR, effectiveDate: TEST_TODAY, reason: null }),
      );
      costs.push(issue!.costCents);
    }
    expect(costs).toEqual([37, 37, 36]);
    expect(await position(cola.id)).toMatchObject({ quantity: 0, valueCents: 0 });
    expect(await reconcilePositions(autocommit())).toEqual([]);
  });

  it("random receipts and issues on the database conserve value and keep the projection true", async () => {
    const cola = await createProduct("COLA");
    let seed = 99;
    const random = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    let received = 0;
    let issued = 0;
    for (let step = 0; step < 25; step += 1) {
      const current = await position(cola.id).catch(() => ({ quantity: 0, valueCents: 0 }));
      if (current.quantity === 0 || random() < 0.4) {
        const cost = Math.floor(random() * 5000) + 1;
        const direct = Math.floor(random() * 50);
        await inTx((tx) =>
          receiveStock(tx, receipt({ directCostCents: direct, lines: [{ productId: cola.id, packs: 1 + Math.floor(random() * 4), unitsPerPack: 1 + Math.floor(random() * 12), lineCostCents: cost }] })),
        );
        received += cost + direct;
      } else {
        const quantity = 1 + Math.floor(random() * current.quantity);
        const [issue] = await inTx((tx) =>
          issueStock(tx, { items: [{ productId: cola.id, quantity }], type: "SALE", sourceType: "sale", sourceId: nextKey("s"), actorId: ACTOR, effectiveDate: TEST_TODAY, reason: null }),
        );
        issued += issue!.costCents;
      }
      const after = await position(cola.id);
      expect(after.valueCents).toBe(received - issued);
      if (after.quantity === 0) expect(after.valueCents).toBe(0);
    }
    expect(await reconcilePositions(autocommit())).toEqual([]);
    expect(await balanceOf(ACCOUNT.INVENTORY)).toBe(received); // issues are posted by the sale flow (phase 4)
  });
});

describe("A13 — later price and cost changes leave history alone", () => {
  it("earlier issue costs are immutable; a new receipt changes only future averages", async () => {
    const cola = await createProduct("COLA");
    await inTx((tx) => receiveStock(tx, receipt({ lines: [{ productId: cola.id, packs: 1, unitsPerPack: 10, lineCostCents: 2000 }] })));
    const [first] = await inTx((tx) =>
      issueStock(tx, { items: [{ productId: cola.id, quantity: 1 }], type: "SALE", sourceType: "sale", sourceId: "s1", actorId: ACTOR, effectiveDate: TEST_TODAY, reason: null }),
    );
    expect(first!.costCents).toBe(200);

    await inTx((tx) => receiveStock(tx, receipt({ lines: [{ productId: cola.id, packs: 1, unitsPerPack: 9, lineCostCents: 3600 }] }))); // 400/unit
    await db.product.update({ where: { id: cola.id }, data: { priceCents: 9900 } });
    const [second] = await inTx((tx) =>
      issueStock(tx, { items: [{ productId: cola.id, quantity: 1 }], type: "SALE", sourceType: "sale", sourceId: "s2", actorId: ACTOR, effectiveDate: TEST_TODAY, reason: null }),
    );
    expect(second!.costCents).toBe(300); // (1800 + 3600) / 18

    const firstMovement = await db.stockMovement.findUniqueOrThrow({ where: { id: first!.movementId } });
    expect(firstMovement.valueDeltaCents).toBe(-200);
    await expect(db.stockMovement.update({ where: { id: first!.movementId }, data: { valueDeltaCents: -300 } })).rejects.toThrow(/immutable/);
  });
});

describe("A16 — losses and owner withdrawals", () => {
  it("loss posts 5100, withdrawal posts 3200, neither touches revenue, both need a reason", async () => {
    const cola = await createProduct("COLA");
    await inTx((tx) => receiveStock(tx, receipt({ lines: [{ productId: cola.id, packs: 1, unitsPerPack: 10, lineCostCents: 2000 }] })));

    const loss = await inTx((tx) =>
      recordLoss(tx, { productId: cola.id, quantity: 2, reason: "Expired", actorId: ACTOR, effectiveDate: TEST_TODAY, idempotencyKey: "loss-1" }),
    );
    expect(loss.issue.costCents).toBe(400);
    expect(loss.entry!.lines.map((line) => `${line.code}:${line.debitCents}:${line.creditCents}`).sort()).toEqual(["1200:0:400", "5100:400:0"]);

    const taken = await inTx((tx) =>
      recordOwnerWithdrawal(tx, { productId: cola.id, quantity: 1, reason: "Keegan's lunch", actorId: ACTOR, effectiveDate: TEST_TODAY, idempotencyKey: "take-1" }),
    );
    expect(taken.entry!.lines.map((line) => `${line.code}:${line.debitCents}:${line.creditCents}`).sort()).toEqual(["1200:0:200", "3200:200:0"]);

    expect(await balanceOf(ACCOUNT.SALES_REVENUE)).toBe(0);
    expect(await balanceOf(ACCOUNT.STOCK_LOSSES)).toBe(400);
    expect(await balanceOf(ACCOUNT.OWNER_DRAWINGS)).toBe(200);
    expect(await balanceOf(ACCOUNT.INVENTORY)).toBe(1400);
    expect(await position(cola.id)).toMatchObject({ quantity: 7, valueCents: 1400 });

    await expect(
      inTx((tx) => recordLoss(tx, { productId: cola.id, quantity: 1, reason: " ", actorId: ACTOR, effectiveDate: TEST_TODAY, idempotencyKey: "loss-2" })),
    ).rejects.toThrow(/why/);
    await expect(
      inTx((tx) => recordLoss(tx, { productId: cola.id, quantity: 8, reason: "Flood", actorId: ACTOR, effectiveDate: TEST_TODAY, idempotencyKey: "loss-3" })),
    ).rejects.toThrow(/Only 7/);
    expect(await position(cola.id)).toMatchObject({ quantity: 7, valueCents: 1400 });
    const equation = accountingEquation(await accountBalances(autocommit(), TEST_TODAY));
    expect(equation.assetsCents).toBe(equation.liabilitiesCents + equation.equityCents);
  });
});

describe("stock counts", () => {
  it("shortage posts 5100 at cost; surplus posts 4100 at the current average; an empty position's surplus is worthless", async () => {
    const cola = await createProduct("COLA");
    const empty = await createProduct("NEW");
    await inTx((tx) => receiveStock(tx, receipt({ lines: [{ productId: cola.id, packs: 1, unitsPerPack: 10, lineCostCents: 2050 }] })));

    const short = await inTx((tx) =>
      applyCountShortage(tx, { productId: cola.id, quantity: 3, reason: "Count 15 Dec", actorId: ACTOR, effectiveDate: TEST_TODAY, idempotencyKey: "count-1" }),
    );
    expect(short.issue.costCents).toBe(615);
    expect(short.entry!.lines.find((line) => line.debitCents > 0)!.code).toBe(ACCOUNT.STOCK_LOSSES);

    const surplus = await inTx((tx) =>
      applyCountSurplus(tx, { productId: cola.id, quantity: 2, reason: "Count 15 Dec", actorId: ACTOR, effectiveDate: TEST_TODAY, idempotencyKey: "count-2" }),
    );
    expect(surplus.valueCents).toBe(410); // average 205 × 2
    expect(surplus.entry!.lines.map((line) => `${line.code}:${line.debitCents}:${line.creditCents}`).sort()).toEqual(["1200:410:0", "4100:0:410"]);
    expect(await position(cola.id)).toMatchObject({ quantity: 9, valueCents: 1845 });

    const free = await inTx((tx) =>
      applyCountSurplus(tx, { productId: empty.id, quantity: 4, reason: "Found a box", actorId: ACTOR, effectiveDate: TEST_TODAY, idempotencyKey: "count-3" }),
    );
    expect(free).toMatchObject({ valueCents: 0, entry: null });
    expect(await position(empty.id)).toMatchObject({ quantity: 4, valueCents: 0 });
    expect(await reconcilePositions(autocommit())).toEqual([]);
  });
});

describe("returns at original cost", () => {
  it("restocks at the pro-rata original issue cost, not today's average", async () => {
    const cola = await createProduct("COLA");
    await inTx((tx) => receiveStock(tx, receipt({ lines: [{ productId: cola.id, packs: 1, unitsPerPack: 3, lineCostCents: 110 }] })));
    const [sold] = await inTx((tx) =>
      issueStock(tx, { items: [{ productId: cola.id, quantity: 3 }], type: "SALE", sourceType: "sale", sourceId: "s1", actorId: ACTOR, effectiveDate: TEST_TODAY, reason: null }),
    );
    await inTx((tx) => receiveStock(tx, receipt({ lines: [{ productId: cola.id, packs: 1, unitsPerPack: 1, lineCostCents: 900 }] }))); // average now 900

    const cost = returnCost({ quantity: 3, costCents: sold!.costCents }, { quantity: 0, costCents: 0 }, 1);
    expect(cost).toBe(37);
    await inTx((tx) => restockReturn(tx, { productId: cola.id, quantity: 1, costCents: cost, sourceType: "sale_return", sourceId: "r1", actorId: ACTOR, effectiveDate: TEST_TODAY }));
    expect(await position(cola.id)).toMatchObject({ quantity: 2, valueCents: 937 });
    expect(await reconcilePositions(autocommit())).toEqual([]);
  });
});

describe("reconcilePositions", () => {
  it("reports a planted discrepancy without fixing it", async () => {
    const cola = await createProduct("COLA");
    await inTx((tx) => receiveStock(tx, receipt({ lines: [{ productId: cola.id, packs: 1, unitsPerPack: 10, lineCostCents: 2000 }] })));
    await db.$executeRaw`UPDATE "stock_position" SET "quantity" = 9 WHERE "productId" = ${cola.id}`;
    expect(await reconcilePositions(autocommit())).toEqual([
      { productId: cola.id, position: { quantity: 9, valueCents: 2000 }, movements: { quantity: 10, valueCents: 2000 } },
    ]);
    expect(await position(cola.id)).toMatchObject({ quantity: 9 });
  });
});
