import "server-only";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { config } from "./config";
import { db } from "./db";

// Phase 1 wiring: Google provider + the `role` additional field (SPEC
// "Entities & schema": input: false, default CUSTOMER). The invite-only
// `databaseHooks`, the DISABLED check and the OWNER_EMAIL bootstrap arrive in
// phase 5 with the sign-in UI.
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
  user: {
    additionalFields: {
      role: {
        type: ["ADMIN", "CUSTOMER"],
        required: false,
        defaultValue: "CUSTOMER",
        input: false, // never settable from the client
      },
    },
  },
  plugins: [nextCookies()],
});
