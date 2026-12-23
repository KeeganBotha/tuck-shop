// Fixtures for the money-flow tests: a stocked shop with priced products.
import { randomUUID } from "node:crypto";
import { autocommit, withSerializableTx } from "@/lib/server/tx";
import { currentQuote } from "@/app/(app)/admin/sales/_data/sales.engine";
import { receiveStock } from "@/app/(app)/admin/stock/_data/inventory.engine";
import { ACTOR, TEST_TODAY, createProduct, db } from "./db";
import { postCapital } from "./engine";

export const key = () => randomUUID();

export async function stockedShop() {
  await postCapital(1000_00);
  const supplierId = (await db.supplier.create({ data: { name: "Makro" } })).id;
  const cola = await createProduct("COLA", 25_00);
  const chips = await createProduct("CHIPS", 12_00);
  await withSerializableTx((tx) =>
    receiveStock(tx, {
      supplierId,
      invoiceRef: "INV-1",
      receivedOn: TEST_TODAY,
      fundsSource: "CASH_BOX",
      directCostCents: 0,
      actorId: ACTOR,
      idempotencyKey: key(),
      lines: [
        { productId: cola.id, packs: 1, unitsPerPack: 10, lineCostCents: 200_00 }, // 20.00 each
        { productId: chips.id, packs: 1, unitsPerPack: 10, lineCostCents: 80_00 }, // 8.00 each
      ],
    }),
  );
  const { quoteVersion } = await currentQuote(autocommit());
  return { supplierId, cola, chips, quoteVersion };
}

export async function quoteVersion() {
  return (await currentQuote(autocommit())).quoteVersion;
}
