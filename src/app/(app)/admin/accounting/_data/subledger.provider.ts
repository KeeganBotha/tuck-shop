import "server-only";
import { clientOf } from "@/lib/server/db";
import type { Tx } from "@/lib/server/tx";
import { ACCOUNT } from "@/lib/shared/chart-of-accounts";

// Customer subledger reads (SPEC "Customer subledger"): balances are ALWAYS
// derived from journal lines — there is no balance column anywhere. Every
// function is keyed by customerAccountId; the caller resolved it from the
// session (customer) or asserted ADMIN (SPEC Exception E1).

export type CustomerRow = {
  id: string;
  email: string;
  displayName: string;
  creditLimitCents: number;
  status: "ACTIVE" | "DISABLED";
};

const customerSelect = {
  id: true,
  email: true,
  displayName: true,
  creditLimitCents: true,
  status: true,
} as const;

export async function findCustomerById(tx: Tx, customerAccountId: string): Promise<CustomerRow | null> {
  return clientOf(tx).customerAccount.findUnique({
    where: { id: customerAccountId },
    select: customerSelect,
  });
}

/**
 * Row lock for the checkout / payment transactions (SPEC rule 2, Exception
 * E3): `SELECT … FOR UPDATE` as a parameterised tagged template.
 */
export async function lockCustomer(tx: Tx, customerAccountId: string): Promise<CustomerRow | null> {
  const rows = await clientOf(tx).$queryRaw<CustomerRow[]>`
    SELECT "id", "email", "displayName", "creditLimitCents", "status"
    FROM "customer_account" WHERE "id" = ${customerAccountId} FOR UPDATE
  `;
  return rows[0] ?? null;
}

export type CustomerSums = {
  /** A = Σ(debit − credit) on 1100 lines for the customer. */
  receivableCents: number;
  /** P = Σ(credit − debit) on 2100 lines for the customer. */
  prepaidCents: number;
};

export async function sumCustomerLines(tx: Tx, customerAccountId: string): Promise<CustomerSums> {
  const client = clientOf(tx);
  const groups = await client.journalLine.groupBy({
    by: ["accountId"],
    where: { customerAccountId },
    _sum: { debitCents: true, creditCents: true },
  });
  if (groups.length === 0) return { receivableCents: 0, prepaidCents: 0 };

  const accounts = await client.ledgerAccount.findMany({
    where: { id: { in: groups.map((group) => group.accountId) } },
    select: { id: true, code: true },
  });
  const codeOf = new Map(accounts.map((account) => [account.id, account.code]));

  let receivableCents = 0;
  let prepaidCents = 0;
  for (const group of groups) {
    const debit = group._sum.debitCents ?? 0;
    const credit = group._sum.creditCents ?? 0;
    const code = codeOf.get(group.accountId);
    if (code === ACCOUNT.ACCOUNTS_RECEIVABLE) receivableCents += debit - credit;
    else if (code === ACCOUNT.CUSTOMER_PREPAYMENTS) prepaidCents += credit - debit;
  }
  return { receivableCents, prepaidCents };
}

/** Every customer's A and P — the reconciliation of Σ A vs 1100 and Σ P vs 2100. */
export async function sumAllCustomerLines(
  tx: Tx,
): Promise<(CustomerSums & { customerAccountId: string })[]> {
  const client = clientOf(tx);
  const accounts = await client.ledgerAccount.findMany({
    where: { code: { in: [ACCOUNT.ACCOUNTS_RECEIVABLE, ACCOUNT.CUSTOMER_PREPAYMENTS] } },
    select: { id: true, code: true },
  });
  const codeOf = new Map(accounts.map((account) => [account.id, account.code]));
  const groups = await client.journalLine.groupBy({
    by: ["customerAccountId", "accountId"],
    where: { customerAccountId: { not: null }, accountId: { in: [...codeOf.keys()] } },
    _sum: { debitCents: true, creditCents: true },
  });
  const byCustomer = new Map<string, CustomerSums>();
  for (const group of groups) {
    if (!group.customerAccountId) continue;
    const sums = byCustomer.get(group.customerAccountId) ?? { receivableCents: 0, prepaidCents: 0 };
    const debit = group._sum.debitCents ?? 0;
    const credit = group._sum.creditCents ?? 0;
    if (codeOf.get(group.accountId) === ACCOUNT.ACCOUNTS_RECEIVABLE) sums.receivableCents += debit - credit;
    else sums.prepaidCents += credit - debit;
    byCustomer.set(group.customerAccountId, sums);
  }
  return [...byCustomer.entries()].map(([customerAccountId, sums]) => ({ customerAccountId, ...sums }));
}

/**
 * Write a new row version for the customer without changing it. Under
 * Serializable isolation a concurrent transaction waiting on `lockCustomer`
 * then fails with a serialization error instead of continuing on a stale
 * snapshot of the journal, and `withSerializableTx` retries it fresh. Called
 * by every flow that posts to the customer's subledger (A11).
 */
export async function touchCustomer(tx: Tx, customerAccountId: string): Promise<void> {
  await clientOf(tx).$executeRaw`
    UPDATE "customer_account" SET "creditLimitCents" = "creditLimitCents" WHERE "id" = ${customerAccountId}
  `;
}
