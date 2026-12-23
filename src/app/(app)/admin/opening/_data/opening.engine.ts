import "server-only";
import { insertAuditEvent } from "@/app/(app)/admin/_data/audit.provider";
import { DomainError } from "@/lib/server/domain-error";
import { isIdempotencyKey } from "@/lib/server/request-hash";
import { withSerializableTx, withUniqueRetry } from "@/lib/server/tx";
import { ACCOUNT } from "@/lib/shared/chart-of-accounts";
import { ISO_DATE_PATTERN, type IsoDate } from "@/lib/shared/dates";
import { MAX_CENTS, isCents } from "@/lib/shared/money";
import { postEntry } from "@/app/(app)/admin/accounting/_data/ledger.engine";
import type { PostLine, PostedEntry } from "@/app/(app)/admin/accounting/_data/ledger.types";
import { recordOpeningStock } from "@/app/(app)/admin/stock/_data/inventory.engine";
import { countJournalEntries, findCustomersByIds, findOpeningBalance, insertOpeningBalance, type OpeningBalanceDto } from "./opening.provider";

// Opening balances (SPEC phase 9 wizard, A18): verified cash/bank/clearing,
// per-customer receivable OR prepaid, stock quantity + cost per SKU,
// equipment, payables. The difference balances to 3000 owner capital and
// the owner approves that exact figure. Never any historic revenue. One
// opening entry ever — the singleton row guards it.

export type OpeningBalancesInput = {
  idempotencyKey: string;
  approvedById: string;
  asOfDate: IsoDate;
  cashBoxCents: number;
  bankCents: number;
  zapperClearingCents: number;
  equipmentCents: number;
  payablesCents: number;
  customers: { customerAccountId: string; receivableCents: number; prepaidCents: number }[];
  stock: { productId: string; quantity: number; unitCostCents: number }[];
  /** The capital plug the owner saw and approved; must equal the computed one. */
  approvedCapitalCents: number;
};

export type OpeningPreview = {
  assetsCents: number;
  liabilitiesCents: number;
  /** assets − liabilities: what 3000 owner capital will be set to. */
  capitalCents: number;
  stockValueCents: number;
  lines: PostLine[];
};

function nonNegative(value: number, label: string): number {
  if (!isCents(value) || value < 0 || value > MAX_CENTS * 100) throw new DomainError("VALIDATION", `${label} must be zero or more.`);
  return value;
}

/** Pure: the opening entry and the capital plug from the wizard's figures. */
export function previewOpening(input: Omit<OpeningBalancesInput, "idempotencyKey" | "approvedById" | "approvedCapitalCents">): OpeningPreview {
  if (!ISO_DATE_PATTERN.test(input.asOfDate)) throw new DomainError("VALIDATION", "Invalid as-of date.");
  const lines: PostLine[] = [];
  let assets = 0;
  let liabilities = 0;
  const debit = (code: number, cents: number, customerAccountId?: string) => {
    if (cents > 0) {
      lines.push({ code, debitCents: cents, customerAccountId });
      assets += cents;
    }
  };
  const credit = (code: number, cents: number, customerAccountId?: string) => {
    if (cents > 0) {
      lines.push({ code, creditCents: cents, customerAccountId });
      liabilities += cents;
    }
  };
  debit(ACCOUNT.CASH_BOX, nonNegative(input.cashBoxCents, "Cash box"));
  debit(ACCOUNT.BANK, nonNegative(input.bankCents, "Bank"));
  debit(ACCOUNT.ZAPPER_CLEARING, nonNegative(input.zapperClearingCents, "Zapper clearing"));
  debit(ACCOUNT.EQUIPMENT, nonNegative(input.equipmentCents, "Equipment"));

  let stockValueCents = 0;
  const seenProducts = new Set<string>();
  for (const item of input.stock) {
    if (seenProducts.has(item.productId)) throw new DomainError("VALIDATION", "A product appears twice.");
    seenProducts.add(item.productId);
    if (!isCents(item.quantity) || item.quantity < 1) throw new DomainError("VALIDATION", "Stock quantities must be whole numbers above zero.");
    stockValueCents += item.quantity * nonNegative(item.unitCostCents, "Unit cost");
  }
  debit(ACCOUNT.INVENTORY, stockValueCents);

  const seenCustomers = new Set<string>();
  for (const customer of input.customers) {
    if (seenCustomers.has(customer.customerAccountId)) throw new DomainError("VALIDATION", "A customer appears twice.");
    seenCustomers.add(customer.customerAccountId);
    const receivable = nonNegative(customer.receivableCents, "Amount owed");
    const prepaid = nonNegative(customer.prepaidCents, "Prepaid credit");
    if (receivable > 0 && prepaid > 0) throw new DomainError("VALIDATION", "A customer either owes or has credit, not both.");
    debit(ACCOUNT.ACCOUNTS_RECEIVABLE, receivable, customer.customerAccountId);
    credit(ACCOUNT.CUSTOMER_PREPAYMENTS, prepaid, customer.customerAccountId);
  }
  credit(ACCOUNT.ACCOUNTS_PAYABLE, nonNegative(input.payablesCents, "Payables"));

  const capitalCents = assets - liabilities;
  if (capitalCents > 0) lines.push({ code: ACCOUNT.OWNER_CAPITAL, creditCents: capitalCents });
  else if (capitalCents < 0) lines.push({ code: ACCOUNT.OWNER_CAPITAL, debitCents: -capitalCents });
  if (lines.length < 2) throw new DomainError("VALIDATION", "Enter at least one opening figure.");
  return { assetsCents: assets, liabilitiesCents: liabilities, capitalCents, stockValueCents, lines };
}

export type OpeningResult = { opening: OpeningBalanceDto; entry: PostedEntry; preview: OpeningPreview };

export async function recordOpeningBalances(input: OpeningBalancesInput): Promise<OpeningResult> {
  if (!isIdempotencyKey(input.idempotencyKey)) throw new DomainError("VALIDATION", "Missing request id; reload and try again.");
  const preview = previewOpening(input);
  if (preview.capitalCents !== input.approvedCapitalCents) {
    throw new DomainError("VALIDATION", `Owner capital works out to ${preview.capitalCents} cents; approve that figure to continue.`);
  }

  return withUniqueRetry(() => withSerializableTx(async (tx) => {
    const existing = await findOpeningBalance(tx);
    if (existing) {
      throw new DomainError("VALIDATION", `Opening balances were already recorded as of ${existing.asOfDate}. Correct them with a reversal and a new entry.`);
    }
    if ((await countJournalEntries(tx)) > 0) {
      throw new DomainError("VALIDATION", "Opening balances must be the first entry in the ledger.");
    }
    const customerIds = input.customers.map((customer) => customer.customerAccountId);
    const customers = await findCustomersByIds(tx, customerIds);
    if (customers.length !== new Set(customerIds).size) throw new DomainError("NOT_FOUND", "One of the customers does not exist.");

    if (input.stock.length > 0) {
      await recordOpeningStock(tx, {
        items: input.stock.map((item) => ({ productId: item.productId, quantity: item.quantity, valueCents: item.quantity * item.unitCostCents })),
        sourceId: input.idempotencyKey,
        actorId: input.approvedById,
        effectiveDate: input.asOfDate,
      });
    }
    const entry = await postEntry(tx, {
      eventType: "OPENING",
      sourceType: "opening_balance",
      sourceId: "opening",
      idempotencyKey: `opening_balance:${input.idempotencyKey}`,
      effectiveDate: input.asOfDate,
      actorId: input.approvedById,
      description: `Opening balances as of ${input.asOfDate}`,
      reason: "Opening balances approved by the owner",
      lines: preview.lines,
    });
    const opening = await insertOpeningBalance(tx, { asOfDate: input.asOfDate, entryId: entry.id, approvedById: input.approvedById });
    await insertAuditEvent(tx, {
      actorId: input.approvedById,
      entity: "opening_balance",
      entityId: opening.id,
      action: "OPENING_BALANCES",
      metadata: { asOfDate: input.asOfDate, capitalCents: preview.capitalCents, entryId: entry.id },
    });
    return { opening, entry, preview };
  }), "opening_balance");
}
