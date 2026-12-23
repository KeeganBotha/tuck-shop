import "server-only";
import { config } from "@/lib/server/config";
import { withSerializableTx, type Tx } from "@/lib/server/tx";
import {
  findAccessByEmail,
  findAuthUser,
  findCustomerByUserId,
  insertCustomer,
  linkCustomerToUser,
  setUserRole,
} from "./customers.provider";

// Who may sign in (SPEC "Roles & access"). Invite-only: Google proves the
// email, and the email must be OWNER_EMAIL or an ACTIVE CustomerAccount.
// These functions run INSIDE Better Auth's sign-in flow, before any session
// exists, so they take the Google-proven identity as arguments. They are an
// engine in the SPEC's sense: internal, called only from `auth.ts`, never
// from an action.

/** Rejection codes. They travel in the sign-in page's `?error=` param, so they say nothing private. */
export type AccessDenial = "not_invited" | "account_disabled" | "email_not_verified";

export type AccessDecision = { allowed: true; isOwner: boolean } | { allowed: false; reason: AccessDenial };

/** The one normal form for an email everywhere it is compared (SPEC schema: lowercased + trimmed). */
export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isOwnerEmail(email: string): boolean {
  return normaliseEmail(email) === config.OWNER_EMAIL;
}

/** May this Google identity have a session? Asked on every sign-in, not only the first. */
export async function decideAccess(tx: Tx, identity: { email: string; emailVerified: boolean }): Promise<AccessDecision> {
  // An unverified address proves nothing about who is signing in.
  if (!identity.emailVerified) return { allowed: false, reason: "email_not_verified" };
  const email = normaliseEmail(identity.email);
  if (email === config.OWNER_EMAIL) return { allowed: true, isOwner: true };
  const account = await findAccessByEmail(tx, email);
  if (!account) return { allowed: false, reason: "not_invited" };
  if (account.status !== "ACTIVE") return { allowed: false, reason: "account_disabled" };
  return { allowed: true, isOwner: false };
}

/**
 * Bring the app's own records in line with a user who is about to get a
 * session: the owner is ADMIN and has a customer account of their own (they
 * shop too); a customer's account is linked to their user on first sign-in.
 * Returns false when the user has no usable account, which refuses the
 * session. Idempotent, so it runs on every sign-in.
 */
export async function provisionAccess(tx: Tx, userId: string): Promise<boolean> {
  const user = await findAuthUser(tx, userId);
  if (!user) return false;
  const email = normaliseEmail(user.email);
  const owner = email === config.OWNER_EMAIL;

  if (owner && user.role !== "ADMIN") await setUserRole(tx, user.id, "ADMIN");
  // Only OWNER_EMAIL is ever ADMIN. If the owner address is changed, the old one steps down.
  if (!owner && user.role === "ADMIN") await setUserRole(tx, user.id, "CUSTOMER");

  const linked = await findCustomerByUserId(tx, user.id);
  if (linked) return owner || linked.status === "ACTIVE";

  const account = await findAccessByEmail(tx, email);
  if (!account) {
    if (!owner) return false;
    await insertCustomer(tx, { email, displayName: user.name.trim() || "Owner", userId: user.id });
    return true;
  }
  if (!owner && account.status !== "ACTIVE") return false;
  // An account already claimed by a different user is never handed over.
  if (account.userId !== null) return false;
  return linkCustomerToUser(tx, account.id, user.id);
}

/** `provisionAccess` in its own transaction, for the session hook. */
export async function provisionAccessForSession(userId: string): Promise<boolean> {
  return withSerializableTx((tx) => provisionAccess(tx, userId));
}
