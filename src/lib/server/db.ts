import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type Prisma } from "@/generated/prisma/client";
import { config } from "./config";
import type { Tx } from "./tx";

const createClient = () =>
  new PrismaClient({
    adapter: new PrismaPg({ connectionString: config.DATABASE_URL }),
  });

// Reuse one client across dev hot reloads to avoid exhausting connections.
const globalForPrisma = globalThis as unknown as {
  prisma?: ReturnType<typeof createClient>;
};

export const db = globalForPrisma.prisma ?? createClient();

if (config.NODE_ENV !== "production") globalForPrisma.prisma = db;

/**
 * Providers unwrap the opaque transaction handle here — the only place. This
 * file is importable from providers alone (ESLint), so nothing above a
 * provider can reach the ORM through a Tx either.
 */
export function clientOf(tx: Tx): Prisma.TransactionClient {
  return tx as unknown as Prisma.TransactionClient;
}
