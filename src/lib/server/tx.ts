import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { db } from "./db";

// The ONE place `$transaction` is called (SPEC "Routes & screens", transactions).
// Services open a Serializable transaction here and pass the opaque `Tx`
// handle down to the engine and providers; only providers unwrap it
// (`clientOf` in db.ts). No network calls inside; keep transactions short.

declare const TX_BRAND: unique symbol;

/** Opaque transaction handle. Services pass it through; providers unwrap it via `clientOf`. */
export type Tx = { readonly [TX_BRAND]: "tx" };

/** Serialization failures are retried this many times before the error surfaces. */
export const MAX_SERIALIZATION_RETRIES = 3;

const TX_OPTIONS = {
  isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
  maxWait: 5_000,
  timeout: 15_000,
} as const;

export async function withSerializableTx<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  let attempt = 0;
  for (;;) {
    try {
      return await db.$transaction(
        (client) => fn(client as unknown as Tx),
        TX_OPTIONS,
      );
    } catch (error) {
      attempt += 1;
      if (attempt <= MAX_SERIALIZATION_RETRIES && isSerializationFailure(error)) {
        continue;
      }
      throw error;
    }
  }
}

type DriverMeta = {
  code?: unknown;
  target?: unknown;
  driverAdapterError?: { cause?: { originalCode?: unknown; kind?: unknown; constraint?: unknown } };
};

/**
 * P2034 is Prisma's "write conflict or deadlock" (SPEC version facts). With
 * the pg driver adapter a raw query inside the transaction surfaces the same
 * condition as P2010 carrying SQLSTATE 40001 (serialization failure) or
 * 40P01 (deadlock) in the driver error; both are safe to retry.
 */
export function isSerializationFailure(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return false;
  if (error.code === "P2034") return true;
  const meta = error.meta as DriverMeta | undefined;
  const cause = meta?.driverAdapterError?.cause;
  const code = cause?.originalCode ?? meta?.code;
  return code === "40001" || code === "40P01" || cause?.kind === "TransactionWriteConflict";
}

/** A unique-constraint violation whose constraint or target names `needle`. */
export function isUniqueViolation(error: unknown, needle: string): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return false;
  const meta = error.meta as DriverMeta | undefined;
  const cause = meta?.driverAdapterError?.cause;
  const unique = error.code === "P2002" || cause?.originalCode === "23505" || cause?.kind === "UniqueConstraintViolation";
  if (!unique) return false;
  const haystack = JSON.stringify(meta ?? {}) + error.message;
  return haystack.includes(needle);
}

/**
 * Two retries of the SAME request racing each other both miss the existing
 * document and one loses the unique index on its idempotency key. Running
 * the flow once more turns that loser into the idempotent replay (A09).
 */
export async function withUniqueRetry<T>(fn: () => Promise<T>, needle: string): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (isUniqueViolation(error, needle)) return fn();
    throw error;
  }
}

/**
 * A handle for READS outside any transaction (pages, reports). Writes always
 * go through `withSerializableTx`; this exists so providers have one
 * signature whether or not a transaction is open.
 */
export function autocommit(): Tx {
  return db as unknown as Tx;
}
