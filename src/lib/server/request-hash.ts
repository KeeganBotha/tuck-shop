import "server-only";
import { createHash } from "node:crypto";

// Idempotency (SPEC rule 3): every mutation carries a client UUID key, and
// the SAME key + actor + payload returns the original result, while the same
// key with a different payload or actor is rejected. The payload is compared
// through this stable hash so documents only store one short string.

function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value as Record<string, unknown>)
        .sort()
        .map((key) => [key, stable((value as Record<string, unknown>)[key])]),
    );
  }
  return value ?? null;
}

export function requestHash(payload: unknown): string {
  return createHash("sha256").update(JSON.stringify(stable(payload))).digest("hex");
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Keys are client-generated UUIDs; anything else is rejected before any work. */
export function isIdempotencyKey(value: string): boolean {
  return UUID_PATTERN.test(value);
}
