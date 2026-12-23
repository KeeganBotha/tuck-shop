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

/**
 * P2034 is Prisma's "write conflict or deadlock" (SPEC version facts); a raw
 * query inside the transaction surfaces the same condition as SQLSTATE 40001.
 */
export function isSerializationFailure(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return false;
  if (error.code === "P2034") return true;
  const meta = error.meta as { code?: unknown } | undefined;
  return meta?.code === "40001";
}

/**
 * A handle for READS outside any transaction (pages, reports). Writes always
 * go through `withSerializableTx`; this exists so providers have one
 * signature whether or not a transaction is open.
 */
export function autocommit(): Tx {
  return db as unknown as Tx;
}
