import "server-only";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import {
  decideAccess,
  provisionAccessForSession,
  type AccessDenial,
} from "@/app/(app)/admin/customers/_data/access.engine";
import { config } from "./config";
import { db } from "./db";
import { autocommit } from "./tx";

// Invite-only Google sign-in (SPEC "Roles & access"). Three gates, each
// enough on its own, all asking the same access engine:
//
// 1. `user.validateUserInfo` runs on EVERY Google sign-in, first or
//    returning, before anything is written. A rejection redirects to
//    /sign-in?error=<code>, which is how the visitor learns why.
// 2. `databaseHooks.user.create.before` refuses to create a user row for an
//    email that is not invited (the SPEC's named hook), and makes the owner
//    ADMIN from the first row.
// 3. `databaseHooks.session.create.before` refuses a session unless the user
//    has a usable customer account, and links that account on first sign-in.
//
// No session cookie cache is configured: every request reads the session
// and role from the database, so a disabled customer or a role change takes
// effect on the next request.

const DENIAL_MESSAGE: Record<AccessDenial, string> = {
  not_invited: "This Google account has not been invited.",
  account_disabled: "This account has been disabled.",
  email_not_verified: "This Google account's email is not verified.",
};

function deny(reason: AccessDenial): never {
  throw new APIError("FORBIDDEN", { code: reason, message: DENIAL_MESSAGE[reason] });
}

export const auth = betterAuth({
  database: prismaAdapter(db, { provider: "postgresql" }),
  secret: config.BETTER_AUTH_SECRET,
  baseURL: config.BETTER_AUTH_URL,
  socialProviders: {
    google: {
      clientId: config.GOOGLE_CLIENT_ID,
      clientSecret: config.GOOGLE_CLIENT_SECRET,
    },
  },
  // Any auth failure in a browser flow lands on the sign-in page, never on
  // Better Auth's own error page.
  onAPIError: { errorURL: "/sign-in" },
  user: {
    additionalFields: {
      role: {
        type: ["ADMIN", "CUSTOMER"],
        required: false,
        defaultValue: "CUSTOMER",
        input: false, // never settable from the client
      },
    },
    validateUserInfo: async ({ user, source }) => {
      // Google is the only way in. Anything else has no invite to match.
      if (source.method !== "oauth" || source.oauth?.providerId !== "google") {
        return { error: "not_invited", errorDescription: DENIAL_MESSAGE.not_invited };
      }
      const decision = await decideAccess(autocommit(), {
        email: typeof user.email === "string" ? user.email : "",
        emailVerified: user.emailVerified === true,
      });
      if (!decision.allowed) {
        return { error: decision.reason, errorDescription: DENIAL_MESSAGE[decision.reason] };
      }
    },
  },
  databaseHooks: {
    user: {
      create: {
        before: async (user) => {
          const decision = await decideAccess(autocommit(), {
            email: user.email,
            emailVerified: user.emailVerified === true,
          });
          if (!decision.allowed) deny(decision.reason);
          return { data: { ...user, role: decision.isOwner ? "ADMIN" : "CUSTOMER" } };
        },
      },
    },
    session: {
      create: {
        before: async (session) => {
          if (!(await provisionAccessForSession(session.userId))) deny("account_disabled");
        },
      },
    },
  },
  plugins: [nextCookies()],
});
