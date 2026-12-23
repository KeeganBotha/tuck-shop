import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { auth } from "./auth";
import { DomainError } from "./domain-error";

export type Role = "ADMIN" | "CUSTOMER";

export type SessionScope = {
  userId: string;
  role: Role;
};

const roleSchema = z.enum(["ADMIN", "CUSTOMER"]);

const getSession = cache(async () =>
  auth.api.getSession({ headers: await headers() }),
);

/**
 * The security gate (PATTERNS.md §2, SPEC Exception E1): every service
 * touching protected data calls this as its first statement. Identity comes
 * from the session only — never as a parameter from the caller. Customer
 * services resolve their customerAccountId from `userId` server-side; admin
 * services assert `role === "ADMIN"`. Redirects when unauthenticated.
 */
export const verifySession = cache(async (): Promise<SessionScope> => {
  const session = await getSession();
  if (!session) redirect("/sign-in");
  // The column is a Prisma enum; anything else is corruption, not an expected error.
  const role = roleSchema.parse(session.user.role);
  return { userId: session.user.id, role };
});

/**
 * The admin gate (SPEC Exception E1): every admin service calls this as its
 * first statement. A signed-in customer gets a DomainError that says nothing
 * about what exists behind the gate (A19). Layout gates are UX only.
 */
export const verifyAdmin = cache(async (): Promise<SessionScope> => {
  const scope = await verifySession();
  if (scope.role !== "ADMIN") {
    throw new DomainError("FORBIDDEN", "Only the shop owner can do that.");
  }
  return scope;
});

/** Session without the redirect — for public pages deciding where to send the visitor. */
export const getOptionalSession = cache(async () => getSession());

/** Display DTO for the signed-in user. Never use for authorization decisions. */
export const getSessionUser = cache(async () => {
  const session = await getSession();
  if (!session) redirect("/sign-in");
  const { name, email, image } = session.user;
  return { name, email, image: image ?? null };
});
