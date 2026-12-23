import "server-only";
import { ACCOUNT } from "@/lib/shared/chart-of-accounts";
import type { PostLine } from "./ledger.types";

// The posting matrix (SPEC "Accounting contract") as line builders. Every
// feature that posts composes one of these, so the matrix lives in exactly
// one place. C = inventory cost captured at sale.

export type FundsCode =
  | typeof ACCOUNT.CASH_BOX
  | typeof ACCOUNT.BANK
  | typeof ACCOUNT.ZAPPER_CLEARING;

export const FUNDS_CODE_BY_METHOD = {
  CASH: ACCOUNT.CASH_BOX,
  EFT: ACCOUNT.BANK,
  ZAPPER: ACCOUNT.ZAPPER_CLEARING,
} as const;

/**
 * A sale: Dr 2100 (prepaid part, customer) + Dr 1100 (tab part, customer) +
 * Dr funds (direct-paid part) + Dr 5000 C / Cr 4000 total + Cr 1200 C. A direct
 * paid sale is ONE entry: revenue is counted once.
 */
export function saleLines(input: {
  customerAccountId: string | null;
  totalCents: number;
  costCents: number;
  prepaidAppliedCents: number;
  receivableCents: number;
  paidDirectCents: number;
  paidDirectCode: FundsCode | null;
}): PostLine[] {
  const lines: PostLine[] = [];
  if (input.prepaidAppliedCents > 0) {
    lines.push({ code: ACCOUNT.CUSTOMER_PREPAYMENTS, debitCents: input.prepaidAppliedCents, customerAccountId: input.customerAccountId ?? undefined });
  }
  if (input.receivableCents > 0) {
    lines.push({ code: ACCOUNT.ACCOUNTS_RECEIVABLE, debitCents: input.receivableCents, customerAccountId: input.customerAccountId ?? undefined });
  }
  if (input.paidDirectCents > 0 && input.paidDirectCode) {
    lines.push({ code: input.paidDirectCode, debitCents: input.paidDirectCents });
  }
  if (input.costCents > 0) {
    lines.push({ code: ACCOUNT.COST_OF_GOODS_SOLD, debitCents: input.costCents });
  }
  lines.push({ code: ACCOUNT.SALES_REVENUE, creditCents: input.totalCents });
  if (input.costCents > 0) {
    lines.push({ code: ACCOUNT.INVENTORY, creditCents: input.costCents });
  }
  return lines;
}

/** A verified deposit: Dr funds / Cr 1100 (settles A first) + Cr 2100 (the rest). */
export function paymentLines(input: {
  customerAccountId: string;
  fundsCode: FundsCode;
  receivableSettledCents: number;
  prepaidAddedCents: number;
}): PostLine[] {
  const lines: PostLine[] = [
    { code: input.fundsCode, debitCents: input.receivableSettledCents + input.prepaidAddedCents },
  ];
  if (input.receivableSettledCents > 0) {
    lines.push({ code: ACCOUNT.ACCOUNTS_RECEIVABLE, creditCents: input.receivableSettledCents, customerAccountId: input.customerAccountId });
  }
  if (input.prepaidAddedCents > 0) {
    lines.push({ code: ACCOUNT.CUSTOMER_PREPAYMENTS, creditCents: input.prepaidAddedCents, customerAccountId: input.customerAccountId });
  }
  return lines;
}

/** Owner funds the shop: Dr funds / Cr 3000. */
export function ownerContributionLines(fundsCode: FundsCode, amountCents: number): PostLine[] {
  return [
    { code: fundsCode, debitCents: amountCents },
    { code: ACCOUNT.OWNER_CAPITAL, creditCents: amountCents },
  ];
}

/** Stock bought: Dr 1200 landed / Cr funds, 2000 payable, or 3000 when the owner paid personally. */
export function stockReceiptLines(input: {
  landedCents: number;
  creditCode: FundsCode | typeof ACCOUNT.ACCOUNTS_PAYABLE | typeof ACCOUNT.OWNER_CAPITAL;
}): PostLine[] {
  return [
    { code: ACCOUNT.INVENTORY, debitCents: input.landedCents },
    { code: input.creditCode, creditCents: input.landedCents },
  ];
}

/** Which account a receipt or expense is credited to, by funds source. */
export const CREDIT_CODE_BY_FUNDS_SOURCE = {
  CASH_BOX: ACCOUNT.CASH_BOX,
  BANK: ACCOUNT.BANK,
  ZAPPER_CLEARING: ACCOUNT.ZAPPER_CLEARING,
  PAYABLE: ACCOUNT.ACCOUNTS_PAYABLE,
  OWNER_PERSONAL: ACCOUNT.OWNER_CAPITAL,
} as const;

/** Stock lost, or a count shortage: Dr 5100 / Cr 1200 at cost. */
export function stockLossLines(costCents: number): PostLine[] {
  return [
    { code: ACCOUNT.STOCK_LOSSES, debitCents: costCents },
    { code: ACCOUNT.INVENTORY, creditCents: costCents },
  ];
}

/** Owner takes stock: Dr 3200 drawings / Cr 1200 at cost — never an expense. */
export function ownerWithdrawalLines(costCents: number): PostLine[] {
  return [
    { code: ACCOUNT.OWNER_DRAWINGS, debitCents: costCents },
    { code: ACCOUNT.INVENTORY, creditCents: costCents },
  ];
}

/** Count surplus: Dr 1200 at current average unit cost / Cr 4100. */
export function countSurplusLines(valueCents: number): PostLine[] {
  return [
    { code: ACCOUNT.INVENTORY, debitCents: valueCents },
    { code: ACCOUNT.STOCK_ADJUSTMENT_GAINS, creditCents: valueCents },
  ];
}
