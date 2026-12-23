import "server-only";
import { clientOf } from "@/lib/server/db";
import type { Tx } from "@/lib/server/tx";
import type { CustomerDto, CustomerStatus, LinkedCustomer } from "./customers.types";

// Customer accounts and the auth rows that hang off them. The account's
// email IS the invite (SPEC roles): there are no tokens. Admin functions are
// shop-wide (Exception E1: the service asserts ADMIN); the customer-facing
// read is keyed by the session's userId.

const customerSelect = {
  id: true,
  email: true,
  displayName: true,
  creditLimitCents: true,
  status: true,
  userId: true,
  createdAt: true,
} as const;

type CustomerRecord = {
  id: string;
  email: string;
  displayName: string;
  creditLimitCents: number;
  status: CustomerStatus;
  userId: string | null;
  createdAt: Date;
};

function toDto(row: CustomerRecord): CustomerDto {
  const { userId, ...rest } = row;
  return { ...rest, hasSignedIn: userId !== null };
}

/** Access decisions need the link itself, so this one returns `userId`. Never sent to a client. */
export type CustomerAccessRow = { id: string; status: CustomerStatus; userId: string | null };

export async function findAccessByEmail(tx: Tx, email: string): Promise<CustomerAccessRow | null> {
  return clientOf(tx).customerAccount.findUnique({
    where: { email },
    select: { id: true, status: true, userId: true },
  });
}

/** The signed-in user's own account (the customer scope, SPEC E1). */
export async function findCustomerByUserId(tx: Tx, userId: string): Promise<LinkedCustomer | null> {
  return clientOf(tx).customerAccount.findUnique({
    where: { userId },
    select: { id: true, displayName: true, status: true, creditLimitCents: true },
  });
}

export async function findCustomerDto(tx: Tx, id: string): Promise<CustomerDto | null> {
  const row = await clientOf(tx).customerAccount.findUnique({ where: { id }, select: customerSelect });
  return row ? toDto(row) : null;
}

export async function findCustomerDtoByEmail(tx: Tx, email: string): Promise<CustomerDto | null> {
  const row = await clientOf(tx).customerAccount.findUnique({ where: { email }, select: customerSelect });
  return row ? toDto(row) : null;
}

export async function insertCustomer(tx: Tx, data: { email: string; displayName: string; userId?: string }): Promise<CustomerDto> {
  const row = await clientOf(tx).customerAccount.create({
    data: { email: data.email, displayName: data.displayName, userId: data.userId ?? null },
    select: customerSelect,
  });
  return toDto(row);
}

/** Link on first sign-in. Only an unlinked account can be claimed. */
export async function linkCustomerToUser(tx: Tx, id: string, userId: string): Promise<boolean> {
  const { count } = await clientOf(tx).customerAccount.updateMany({
    where: { id, userId: null },
    data: { userId },
  });
  return count === 1;
}

export async function updateCreditLimit(tx: Tx, id: string, creditLimitCents: number): Promise<CustomerDto> {
  const row = await clientOf(tx).customerAccount.update({ where: { id }, data: { creditLimitCents }, select: customerSelect });
  return toDto(row);
}

export async function updateCustomerStatus(tx: Tx, id: string, status: CustomerStatus): Promise<CustomerDto> {
  const row = await clientOf(tx).customerAccount.update({ where: { id }, data: { status }, select: customerSelect });
  return toDto(row);
}

export async function listCustomers(tx: Tx, limit: number): Promise<{ customers: CustomerDto[]; total: number }> {
  const client = clientOf(tx);
  const [rows, total] = await Promise.all([
    client.customerAccount.findMany({ select: customerSelect, orderBy: { displayName: "asc" }, take: limit }),
    client.customerAccount.count(),
  ]);
  return { customers: rows.map(toDto), total };
}

/** The user id behind a customer account, for ending their sessions. Never sent to a client. */
export async function findLinkedUserId(tx: Tx, customerAccountId: string): Promise<string | null> {
  const row = await clientOf(tx).customerAccount.findUnique({ where: { id: customerAccountId }, select: { userId: true } });
  return row?.userId ?? null;
}

// ——— auth rows ———

export type AuthUserRow = { id: string; email: string; name: string; role: "ADMIN" | "CUSTOMER" };

export async function findAuthUser(tx: Tx, userId: string): Promise<AuthUserRow | null> {
  return clientOf(tx).user.findUnique({ where: { id: userId }, select: { id: true, email: true, name: true, role: true } });
}

export async function setUserRole(tx: Tx, userId: string, role: "ADMIN" | "CUSTOMER"): Promise<void> {
  await clientOf(tx).user.update({ where: { id: userId }, data: { role }, select: { id: true } });
}

/** End every session of a user: a disabled customer is signed out everywhere at once. */
export async function deleteUserSessions(tx: Tx, userId: string): Promise<number> {
  const { count } = await clientOf(tx).session.deleteMany({ where: { userId } });
  return count;
}
