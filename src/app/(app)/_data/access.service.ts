import "server-only";
import { DomainError } from "@/lib/server/domain-error";
import { verifySession, type SessionScope } from "@/lib/server/session";
import { autocommit } from "@/lib/server/tx";
import { findCustomerByUserId } from "@/app/(app)/admin/customers/_data/customers.provider";

// The customer scope (SPEC Exception E1). `verifySession()` proves who is
// signed in; this resolves THEIR customer account from the session's userId.
// No function here takes an identity: a customer can only ever reach the
// account linked to their own user.

export type CustomerScope = SessionScope & { customerAccountId: string };

/**
 * First statement of every customer service. Throws for a signed-in user
 * with no usable account (disabled since they signed in, or never linked).
 */
export async function verifyCustomer(): Promise<CustomerScope> {
  const scope = await verifySession();
  const account = await findCustomerByUserId(autocommit(), scope.userId);
  if (!account || account.status !== "ACTIVE") {
    throw new DomainError("FORBIDDEN", "This account is disabled. Ask the shop owner.");
  }
  return { ...scope, customerAccountId: account.id };
}

export type AppAccess = {
  /** BLOCKED: signed in, but the account was disabled or is missing. */
  state: "OK" | "BLOCKED";
  isAdmin: boolean;
  displayName: string;
};

/** What the app shell needs to decide what to render. UX only; services gate themselves. */
export async function getAppAccess(): Promise<AppAccess> {
  const scope = await verifySession();
  const account = await findCustomerByUserId(autocommit(), scope.userId);
  return {
    state: account && account.status === "ACTIVE" ? "OK" : "BLOCKED",
    isAdmin: scope.role === "ADMIN",
    displayName: account?.displayName ?? "",
  };
}
