import "server-only";
import { z } from "zod";

// The ONLY file allowed to touch process.env (PATTERNS.md §6).
// Validated once at startup — a missing or malformed variable fails fast here
// (the deployment guard: a bad env fails the BUILD, not runtime).
// DIRECT_DATABASE_URL is consumed only by prisma.config.ts (migrations) and
// TEST_DATABASE_URL only by vitest.config.mts — neither is read at runtime.

// The runtime is the authority on zone names. (Intl.supportedValuesOf omits
// "UTC" and the Etc/* aliases, so it can't be used as the allowlist.)
function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const schema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  DATABASE_URL: z.url(),
  BETTER_AUTH_SECRET: z.string().min(32),
  BETTER_AUTH_URL: z.url(),
  GOOGLE_CLIENT_ID: z.string().min(1),
  GOOGLE_CLIENT_SECRET: z.string().min(1),
  // The admin's Google email (SPEC roles): bootstrapped as ADMIN. Lowercased
  // and trimmed here so every comparison against a Google email is exact.
  OWNER_EMAIL: z.email().transform((value) => value.trim().toLowerCase()),
  // Every "today" and effective date is computed in this zone (SPEC rule 9).
  APP_TIMEZONE: z.string().refine(isValidTimeZone, {
    message: "APP_TIMEZONE must be an IANA zone name, e.g. Africa/Johannesburg",
  }),
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  throw new Error(
    `Invalid environment variables:\n${z.prettifyError(parsed.error)}`,
  );
}

export const config = parsed.data;
