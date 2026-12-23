// Seed (SPEC phase 1): chart of accounts, the current period, the settings
// singleton, and INACTIVE placeholder products with null prices (real
// products, sizes and prices wait on owner decision D4). Idempotent: every
// write is an upsert keyed on a stable identifier, so re-running changes
// nothing. Runs under plain Node 24 (`npm run db:seed`), hence the explicit
// .ts import and no `server-only`. Tooling file: may read process.env.
import { fileURLToPath } from "node:url";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type Prisma } from "../src/generated/prisma/client.ts";
import { CHART_OF_ACCOUNTS } from "../src/lib/shared/chart-of-accounts.ts";
import { fromIsoDate, monthBoundsOf, todayInTimeZone, type IsoDate } from "../src/lib/shared/dates.ts";

export type SeedClient = Prisma.TransactionClient;

export async function seedChartOfAccounts(client: SeedClient): Promise<number> {
  for (const account of CHART_OF_ACCOUNTS) {
    await client.ledgerAccount.upsert({
      where: { code: account.code },
      create: account,
      update: { name: account.name, type: account.type, normalSide: account.normalSide, isControl: account.isControl },
    });
  }
  return CHART_OF_ACCOUNTS.length;
}

/** The calendar-month period containing `today`, created OPEN if missing. */
export async function seedCurrentPeriod(client: SeedClient, today: IsoDate) {
  const { startDate, endDate } = monthBoundsOf(today);
  return client.period.upsert({
    where: { startDate: fromIsoDate(startDate) },
    create: { startDate: fromIsoDate(startDate), endDate: fromIsoDate(endDate) },
    update: {},
  });
}

export async function seedShopSettings(client: SeedClient) {
  return client.shopSettings.upsert({
    where: { id: "settings" },
    create: { id: "settings" },
    update: {},
  });
}

// Placeholder catalogue (D4 pending): inactive, unpriced, so nothing can be
// sold until the owner sets real prices. Category is DRINKS | SNACKS.
export const PLACEHOLDER_PRODUCTS: readonly { sku: string; name: string; size: string; category: "DRINKS" | "SNACKS" }[] = [
  { sku: "DRK-REDBULL-250", name: "Red Bull", size: "250ml", category: "DRINKS" },
  { sku: "DRK-MONSTER-MUCHO-500", name: "Monster Mucho Loco", size: "500ml", category: "DRINKS" },
  { sku: "DRK-COKE-300", name: "Coca-Cola", size: "300ml", category: "DRINKS" },
  { sku: "DRK-COKE-ZERO-300", name: "Coca-Cola Zero", size: "300ml", category: "DRINKS" },
  { sku: "DRK-SPRITE-300", name: "Sprite", size: "300ml", category: "DRINKS" },
  { sku: "DRK-FANTA-ORANGE-300", name: "Fanta Orange", size: "300ml", category: "DRINKS" },
  { sku: "DRK-WATER-STILL-500", name: "Still water", size: "500ml", category: "DRINKS" },
  { sku: "SNK-KITKAT-4F", name: "Kit Kat", size: "4-finger", category: "SNACKS" },
  { sku: "SNK-BARONE-55", name: "Bar One", size: "55g", category: "SNACKS" },
  { sku: "SNK-LUNCHBAR-48", name: "Lunch Bar", size: "48g", category: "SNACKS" },
  { sku: "SNK-LAYS-SALTED-36", name: "Lay's Salted", size: "36g", category: "SNACKS" },
  { sku: "SNK-SIMBA-CHUTNEY-36", name: "Simba Mrs Ball's Chutney", size: "36g", category: "SNACKS" },
  { sku: "SNK-NIKNAKS-50", name: "Nik Naks Cheese", size: "50g", category: "SNACKS" },
  { sku: "SNK-DORITOS-45", name: "Doritos Sweet Chilli", size: "45g", category: "SNACKS" },
];

export async function seedProducts(client: SeedClient): Promise<number> {
  for (const product of PLACEHOLDER_PRODUCTS) {
    await client.product.upsert({
      where: { sku: product.sku },
      create: { ...product, priceCents: null, active: false },
      update: {}, // never overwrite owner edits (name, size, price, active)
    });
  }
  return PLACEHOLDER_PRODUCTS.length;
}

export async function seedAll(client: SeedClient, today: IsoDate) {
  const accounts = await seedChartOfAccounts(client);
  const period = await seedCurrentPeriod(client, today);
  await seedShopSettings(client);
  const products = await seedProducts(client);
  return { accounts, period, products };
}

async function main() {
  const url = process.env["DIRECT_DATABASE_URL"] || process.env["DATABASE_URL"];
  const timeZone = process.env["APP_TIMEZONE"];
  if (!url || !timeZone) throw new Error("DATABASE_URL and APP_TIMEZONE are required to seed");
  const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  try {
    const today = todayInTimeZone(timeZone);
    const result = await seedAll(client, today);
    console.log(
      `Seeded ${result.accounts} ledger accounts, period ${result.period.startDate.toISOString().slice(0, 10)} (${result.period.status}), settings, ${result.products} placeholder products.`,
    );
  } finally {
    await client.$disconnect();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await main();
}
