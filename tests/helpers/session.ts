// Test-only: who is "signed in". Test files mock `@/lib/server/auth` so that
// `auth.api.getSession` returns `currentSession()`, and mock `next/headers`
// and `next/cache` (no request exists under vitest). The REAL session.ts,
// verifyAdmin, verifyCustomer and every service run on top of that; only the
// cookie-to-user lookup is replaced.
import { db } from "./db";

type FakeSession = { user: { id: string; role: string; name: string; email: string; image: null }; session: { id: string } } | null;

let current: FakeSession = null;

export const currentSession = () => current;

export function signOut(): void {
  current = null;
}

export function signInAs(user: { id: string; role: string; name: string; email: string }): void {
  current = { user: { ...user, image: null }, session: { id: `session-${user.id}` } };
}

/** A user row plus an ACTIVE customer account linked to it. */
export async function createSignedUpCustomer(email: string, creditLimitCents = 0, role: "ADMIN" | "CUSTOMER" = "CUSTOMER") {
  const now = new Date();
  const user = await db.user.create({
    data: { id: `user-${email}`, name: email.split("@")[0]!, email, emailVerified: true, role, createdAt: now, updatedAt: now },
  });
  const account = await db.customerAccount.create({
    data: { email, displayName: user.name, creditLimitCents, userId: user.id },
  });
  return { user: { id: user.id, role: user.role, name: user.name, email: user.email }, account };
}
