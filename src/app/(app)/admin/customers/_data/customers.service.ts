import "server-only";
import { DomainError } from "@/lib/server/domain-error";
import { verifyAdmin } from "@/lib/server/session";
import { autocommit, isUniqueViolation, withSerializableTx } from "@/lib/server/tx";
import { insertAuditEvent } from "@/app/(app)/admin/_data/audit.provider";
import { lockCustomer } from "@/app/(app)/admin/accounting/_data/subledger.provider";
import { isOwnerEmail } from "./access.engine";
import {
  deleteUserSessions,
  findCustomerDto,
  findCustomerDtoByEmail,
  findLinkedUserId,
  insertCustomer,
  listCustomers as listCustomerRows,
  updateCreditLimit,
  updateCustomerStatus,
} from "./customers.provider";
import type { InviteCustomerInput, ResolveRequestInput, SetCreditLimitInput, SetCustomerStatusInput } from "./customers.schemas";
import type { CustomerDto } from "./customers.types";
import { decideRequest, listRequests, lockRequest, type CorrectionRequestDto } from "./requests.provider";
import { customerPosition, type CustomerPosition } from "@/app/(app)/admin/accounting/_data/subledger.engine";
import { sumAllCustomerLines } from "@/app/(app)/admin/accounting/_data/subledger.provider";

// Admin-only (SPEC roles): every function asserts ADMIN as its first
// statement, and every mutation writes its audit row in the same transaction
// (rule 14). Audit metadata never holds an email address (rule 12).

export async function listCustomers(limit: number): Promise<{ customers: CustomerDto[]; total: number }> {
  await verifyAdmin();
  return listCustomerRows(autocommit(), limit);
}

/** The invite is the account itself: once it exists, that Google email can sign in. Starts at limit 0. */
export async function inviteCustomer(input: InviteCustomerInput): Promise<CustomerDto> {
  const admin = await verifyAdmin();
  try {
    return await withSerializableTx(async (tx) => {
      if (await findCustomerDtoByEmail(tx, input.email)) {
        throw new DomainError("VALIDATION", "That email address already has an account.");
      }
      const customer = await insertCustomer(tx, { email: input.email, displayName: input.displayName });
      await insertAuditEvent(tx, {
        actorId: admin.userId,
        entity: "customer_account",
        entityId: customer.id,
        action: "CUSTOMER_INVITED",
      });
      return customer;
    });
  } catch (error) {
    // Two invites of the same address racing each other.
    if (isUniqueViolation(error, "email")) {
      throw new DomainError("VALIDATION", "That email address already has an account.");
    }
    throw error;
  }
}

export async function setCreditLimit(input: SetCreditLimitInput): Promise<CustomerDto> {
  const admin = await verifyAdmin();
  return withSerializableTx(async (tx) => {
    // The same row lock checkout takes, so a limit change and a sale never interleave.
    const current = await lockCustomer(tx, input.customerAccountId);
    if (!current) throw new DomainError("NOT_FOUND", "That customer does not exist.");
    if (current.creditLimitCents === input.creditLimit) return (await findCustomerDto(tx, current.id))!;
    const customer = await updateCreditLimit(tx, current.id, input.creditLimit);
    await insertAuditEvent(tx, {
      actorId: admin.userId,
      entity: "customer_account",
      entityId: customer.id,
      action: "CREDIT_LIMIT_CHANGED",
      metadata: { fromCents: current.creditLimitCents, toCents: input.creditLimit },
    });
    return customer;
  });
}

/** Disabling signs the customer out everywhere at once; their history and balance stay. */
export async function setCustomerStatus(input: SetCustomerStatusInput): Promise<CustomerDto> {
  const admin = await verifyAdmin();
  return withSerializableTx(async (tx) => {
    const current = await lockCustomer(tx, input.customerAccountId);
    if (!current) throw new DomainError("NOT_FOUND", "That customer does not exist.");
    if (input.status === "DISABLED" && isOwnerEmail(current.email)) {
      throw new DomainError("VALIDATION", "The owner's own account cannot be disabled.");
    }
    if (current.status === input.status) return (await findCustomerDto(tx, current.id))!;
    const customer = await updateCustomerStatus(tx, current.id, input.status);
    let sessionsEnded = 0;
    if (input.status === "DISABLED") {
      const userId = await findLinkedUserId(tx, current.id);
      if (userId) sessionsEnded = await deleteUserSessions(tx, userId);
    }
    await insertAuditEvent(tx, {
      actorId: admin.userId,
      entity: "customer_account",
      entityId: customer.id,
      action: input.status === "DISABLED" ? "CUSTOMER_DISABLED" : "CUSTOMER_ENABLED",
      metadata: { sessionsEnded },
    });
    return customer;
  });
}

export type CustomerWithBalance = CustomerDto & {
  /** Positive = prepaid credit, negative = owes. */
  balanceCents: number;
  owedCents: number;
  prepaidCents: number;
};

/** Every customer with what they owe or hold, from the journal (no stored balance exists). */
export async function getCustomersWithBalances(limit: number): Promise<{ customers: CustomerWithBalance[]; total: number }> {
  await verifyAdmin();
  const tx = autocommit();
  const [{ customers, total }, sums] = await Promise.all([listCustomerRows(tx, limit), sumAllCustomerLines(tx)]);
  const byId = new Map(sums.map((sum) => [sum.customerAccountId, sum]));
  return {
    total,
    customers: customers.map((customer) => {
      const sum = byId.get(customer.id) ?? { receivableCents: 0, prepaidCents: 0 };
      return {
        ...customer,
        owedCents: sum.receivableCents,
        prepaidCents: sum.prepaidCents,
        balanceCents: sum.prepaidCents - sum.receivableCents,
      };
    }),
  };
}

export async function getCustomer(id: string): Promise<{ customer: CustomerDto; position: CustomerPosition } | null> {
  await verifyAdmin();
  const tx = autocommit();
  const customer = await findCustomerDto(tx, id);
  if (!customer) return null;
  return { customer, position: await customerPosition(tx, id) };
}

export async function getCorrectionRequests(status: "OPEN" | "CLOSED", limit: number): Promise<{ requests: CorrectionRequestDto[]; total: number }> {
  await verifyAdmin();
  return listRequests(autocommit(), status, limit);
}

/** Close a request with a note the customer can read. It moves no money by itself. */
export async function resolveCorrectionRequest(input: ResolveRequestInput): Promise<void> {
  const admin = await verifyAdmin();
  await withSerializableTx(async (tx) => {
    const request = await lockRequest(tx, input.requestId);
    if (!request) throw new DomainError("NOT_FOUND", "That request does not exist.");
    if (request.status !== "OPEN") throw new DomainError("VALIDATION", "That request has already been closed.");
    await decideRequest(tx, request.id, { status: input.outcome, resolution: input.resolution, resolvedById: admin.userId });
    await insertAuditEvent(tx, {
      actorId: admin.userId,
      entity: "correction_request",
      entityId: request.id,
      action: "REQUEST_RESOLVED",
      metadata: { outcome: input.outcome },
    });
  });
}
