import { beforeEach, describe, expect, it } from "vitest";
import { config } from "@/lib/server/config";
import { autocommit, withSerializableTx } from "@/lib/server/tx";
import { decideAccess, provisionAccess } from "@/app/(app)/admin/customers/_data/access.engine";
import { createCustomer, db, freshDatabase } from "./helpers/db";

// Phase 5: who may sign in (SPEC "Roles & access"). The rules behind the
// three Better Auth gates, against real Postgres.

const OWNER = config.OWNER_EMAIL;

async function createUser(email: string, role: "ADMIN" | "CUSTOMER" = "CUSTOMER", name = "Test Person") {
  const now = new Date();
  return db.user.create({
    data: { id: `user-${email}`, name, email, emailVerified: true, role, createdAt: now, updatedAt: now },
  });
}

const decide = (email: string, emailVerified = true) => decideAccess(autocommit(), { email, emailVerified });
const provision = (userId: string) => withSerializableTx((tx) => provisionAccess(tx, userId));

beforeEach(async () => {
  await freshDatabase();
});

describe("decideAccess", () => {
  it("lets the owner in with no customer account yet", async () => {
    expect(await decide(OWNER)).toEqual({ allowed: true, isOwner: true });
    expect(await decide(`  ${OWNER.toUpperCase()} `)).toEqual({ allowed: true, isOwner: true });
  });

  it("refuses an email nobody invited", async () => {
    expect(await decide("stranger@example.test")).toEqual({ allowed: false, reason: "not_invited" });
  });

  it("lets an invited ACTIVE customer in, whatever the casing Google sends", async () => {
    await createCustomer("invited@example.test");
    expect(await decide("Invited@Example.Test")).toEqual({ allowed: true, isOwner: false });
  });

  it("refuses a DISABLED customer", async () => {
    const customer = await createCustomer("off@example.test");
    await db.customerAccount.update({ where: { id: customer.id }, data: { status: "DISABLED" } });
    expect(await decide("off@example.test")).toEqual({ allowed: false, reason: "account_disabled" });
  });

  it("refuses an unverified email even when it is invited, and even for the owner", async () => {
    await createCustomer("invited@example.test");
    expect(await decide("invited@example.test", false)).toEqual({ allowed: false, reason: "email_not_verified" });
    expect(await decide(OWNER, false)).toEqual({ allowed: false, reason: "email_not_verified" });
  });
});

describe("provisionAccess", () => {
  it("bootstraps the owner: ADMIN plus their own customer account at limit 0", async () => {
    const user = await createUser(OWNER, "CUSTOMER", "Keegan");
    expect(await provision(user.id)).toBe(true);

    expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).role).toBe("ADMIN");
    const account = await db.customerAccount.findUniqueOrThrow({ where: { email: OWNER } });
    expect(account).toMatchObject({ userId: user.id, displayName: "Keegan", creditLimitCents: 0, status: "ACTIVE" });
  });

  it("is idempotent: a second sign-in changes nothing", async () => {
    const user = await createUser(OWNER);
    await provision(user.id);
    expect(await provision(user.id)).toBe(true);
    expect(await db.customerAccount.count()).toBe(1);
  });

  it("links the owner to an account that was created for them beforehand", async () => {
    const existing = await createCustomer(OWNER, 50_00);
    const user = await createUser(OWNER);
    expect(await provision(user.id)).toBe(true);
    const account = await db.customerAccount.findUniqueOrThrow({ where: { id: existing.id } });
    expect(account).toMatchObject({ userId: user.id, creditLimitCents: 50_00 });
    expect(await db.customerAccount.count()).toBe(1);
  });

  it("links an invited customer on first sign-in and leaves them a CUSTOMER", async () => {
    const invited = await createCustomer("invited@example.test");
    const user = await createUser("invited@example.test");
    expect(await provision(user.id)).toBe(true);
    expect((await db.customerAccount.findUniqueOrThrow({ where: { id: invited.id } })).userId).toBe(user.id);
    expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).role).toBe("CUSTOMER");
  });

  it("refuses a user with no invite and creates nothing", async () => {
    const user = await createUser("stranger@example.test");
    expect(await provision(user.id)).toBe(false);
    expect(await db.customerAccount.count()).toBe(0);
  });

  it("refuses a customer disabled before their first sign-in, and one disabled after linking", async () => {
    const never = await createCustomer("never@example.test");
    await db.customerAccount.update({ where: { id: never.id }, data: { status: "DISABLED" } });
    expect(await provision((await createUser("never@example.test")).id)).toBe(false);
    expect((await db.customerAccount.findUniqueOrThrow({ where: { id: never.id } })).userId).toBeNull();

    const linked = await createCustomer("linked@example.test");
    const user = await createUser("linked@example.test");
    expect(await provision(user.id)).toBe(true);
    await db.customerAccount.update({ where: { id: linked.id }, data: { status: "DISABLED" } });
    expect(await provision(user.id)).toBe(false);
  });

  it("never hands an account already claimed by one user to another", async () => {
    const account = await createCustomer("shared@example.test");
    await db.customerAccount.update({ where: { id: account.id }, data: { userId: "someone-else" } });
    const user = await createUser("shared@example.test");
    expect(await provision(user.id)).toBe(false);
    expect((await db.customerAccount.findUniqueOrThrow({ where: { id: account.id } })).userId).toBe("someone-else");
  });

  it("only OWNER_EMAIL is ever ADMIN: any other admin steps down at sign-in", async () => {
    await createCustomer("former@example.test");
    const user = await createUser("former@example.test", "ADMIN");
    expect(await provision(user.id)).toBe(true);
    expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).role).toBe("CUSTOMER");
  });

  it("refuses a user id that does not exist", async () => {
    expect(await provision("no-such-user")).toBe(false);
  });
});
