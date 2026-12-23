// Plain-language names for the codes the books use. Display only.

export const METHOD_LABEL = { CASH: "Cash", EFT: "EFT", ZAPPER: "Zapper" } as const;

export const SOURCE_LABEL = {
  CASH_BOX: "Cash box",
  BANK: "Bank account",
  ZAPPER_CLEARING: "Zapper (not yet paid out)",
  PAYABLE: "On account with the supplier",
  OWNER_PERSONAL: "Owner's own pocket",
} as const;

export const CASH_EVENT_LABEL = {
  OWNER_CONTRIBUTION: "Owner puts money in",
  OWNER_DRAWING: "Owner takes money out",
  EXPENSE: "Expense",
  SUPPLIER_PAYMENT: "Pay a supplier",
  ZAPPER_SETTLEMENT: "Zapper payout",
  TRANSFER: "Move money between cash box and bank",
} as const;

export const EXPENSE_LABEL: Record<number, string> = {
  5200: "Payment fees",
  5300: "Transport",
  5400: "Operating expenses",
  5500: "Depreciation",
};

export const EVENT_TYPE_LABEL: Record<string, string> = {
  OPENING: "Opening balances",
  SALE: "Sale",
  PAYMENT_VERIFIED: "Payment verified",
  STOCK_RECEIPT: "Stock received",
  RETURN: "Return",
  REFUND: "Credit paid out",
  REVERSAL: "Reversal",
  STOCK_LOSS: "Stock loss",
  OWNER_WITHDRAWAL: "Owner took stock",
  COUNT_SURPLUS: "Count surplus",
  COUNT_SHORTAGE: "Count shortage",
  CASH_EVENT: "Money event",
  MANUAL_ADJUSTMENT: "Manual adjustment",
  SUBLEDGER_OFFSET: "Customer balance tidy-up",
};

export const options = <T extends string>(labels: Record<T, string>, keys?: readonly T[]) =>
  (keys ?? (Object.keys(labels) as T[])).map((value) => ({ value, label: labels[value] }));
