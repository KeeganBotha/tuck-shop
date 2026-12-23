// Browser-test fixture (tooling file: may read process.env). Wipes the TEST
// database and leaves a seeded shop with a signed-in owner, a signed-in
// customer, and a few payment claims and correction requests to act on.
// Runs under plain Node, like prisma/seed.mts. It refuses any database other
// than TEST_DATABASE_URL, so it can never wipe real data.
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../src/generated/prisma/client.ts";
import { fromIsoDate, todayInTimeZone } from "../../src/lib/shared/dates.ts";
import { seedAll } from "../../prisma/seed.mts";
import { ADMIN_TOKEN, CUSTOMER_TOKEN, VIEWPORTS } from "./fixtures.ts";

const url = process.env["TEST_DATABASE_URL"];
const timeZone = process.env["APP_TIMEZONE"];
if (!url || !timeZone) throw new Error("TEST_DATABASE_URL and APP_TIMEZONE are required");
if (url === process.env["DATABASE_URL"] && process.env["CI"] !== "true") {
  throw new Error("TEST_DATABASE_URL must differ from DATABASE_URL: the browser tests wipe their database.");
}

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });

async function signedInUser(email: string, name: string, role: "ADMIN" | "CUSTOMER", token: string) {
  const now = new Date();
  const user = await db.user.create({
    data: { id: `e2e-${role.toLowerCase()}`, name, email, emailVerified: true, role, createdAt: now, updatedAt: now },
  });
  const account = await db.customerAccount.create({ data: { email, displayName: name, userId: user.id } });
  await db.session.create({
    data: {
      id: `e2e-session-${role.toLowerCase()}`,
      token,
      userId: user.id,
      expiresAt: new Date(now.getTime() + 24 * 60 * 60 * 1000),
      createdAt: now,
      updatedAt: now,
    },
  });
  return { user, account };
}

try {
  const tables = await db.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
  `;
  await db.$executeRawUnsafe(`TRUNCATE ${tables.map((row) => `"${row.tablename}"`).join(", ")} RESTART IDENTITY CASCADE`);

  const today = todayInTimeZone(timeZone);
  await seedAll(db, today);
  await signedInUser("owner@example.test", "Olivia Owner", "ADMIN", ADMIN_TOKEN);
  const customer = await signedInUser("casey@example.test", "Casey Customer", "CUSTOMER", CUSTOMER_TOKEN);

  // One claim and one request per viewport run, so each run has one to decide.
  for (const [index, viewport] of VIEWPORTS.entries()) {
    await db.payment.create({
      data: {
        customerAccountId: customer.account.id,
        method: "EFT",
        amountCents: 100_00 + index * 100,
        reference: `claim ${viewport}`,
        claimedOn: fromIsoDate(today),
        submittedById: customer.user.id,
        idempotencyKey: `e2e-claim-${viewport}`,
      },
    });
    await db.correctionRequest.create({
      data: { customerAccountId: customer.account.id, message: `I think I was charged twice (${viewport})` },
    });
  }
} finally {
  await db.$disconnect();
}
