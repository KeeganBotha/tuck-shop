// The chart of accounts (SPEC "Accounting contract"). Codes are stable
// forever; the seed upserts these rows and the ledger engine posts by code.
// Shared (no server-only) because the seed runs under plain Node.

export type AccountType =
  | "ASSET"
  | "CONTRA_ASSET"
  | "LIABILITY"
  | "EQUITY"
  | "CONTRA_EQUITY"
  | "REVENUE"
  | "CONTRA_REVENUE"
  | "EXPENSE";

export type Side = "DEBIT" | "CREDIT";

export type ChartAccount = {
  code: number;
  name: string;
  type: AccountType;
  normalSide: Side;
  /** Only subledger/stock events may post here; manual adjustments never can. */
  isControl: boolean;
};

export const ACCOUNT = {
  CASH_BOX: 1000,
  BANK: 1010,
  ZAPPER_CLEARING: 1020,
  ACCOUNTS_RECEIVABLE: 1100,
  INVENTORY: 1200,
  EQUIPMENT: 1500,
  ACCUMULATED_DEPRECIATION: 1590,
  ACCOUNTS_PAYABLE: 2000,
  CUSTOMER_PREPAYMENTS: 2100,
  OWNER_CAPITAL: 3000,
  RETAINED_EARNINGS: 3100,
  OWNER_DRAWINGS: 3200,
  SALES_REVENUE: 4000,
  SALES_RETURNS: 4090,
  STOCK_ADJUSTMENT_GAINS: 4100,
  COST_OF_GOODS_SOLD: 5000,
  STOCK_LOSSES: 5100,
  PAYMENT_FEES: 5200,
  TRANSPORT: 5300,
  OPERATING_EXPENSES: 5400,
  DEPRECIATION: 5500,
} as const;

export type AccountCode = (typeof ACCOUNT)[keyof typeof ACCOUNT];

export const CHART_OF_ACCOUNTS: readonly ChartAccount[] = [
  { code: 1000, name: "Cash box", type: "ASSET", normalSide: "DEBIT", isControl: false },
  { code: 1010, name: "Business bank funds", type: "ASSET", normalSide: "DEBIT", isControl: false },
  { code: 1020, name: "Zapper clearing", type: "ASSET", normalSide: "DEBIT", isControl: false },
  { code: 1100, name: "Accounts receivable", type: "ASSET", normalSide: "DEBIT", isControl: true },
  { code: 1200, name: "Inventory", type: "ASSET", normalSide: "DEBIT", isControl: true },
  { code: 1500, name: "Equipment", type: "ASSET", normalSide: "DEBIT", isControl: false },
  { code: 1590, name: "Accumulated depreciation", type: "CONTRA_ASSET", normalSide: "CREDIT", isControl: false },
  { code: 2000, name: "Accounts payable", type: "LIABILITY", normalSide: "CREDIT", isControl: false },
  { code: 2100, name: "Customer prepayments", type: "LIABILITY", normalSide: "CREDIT", isControl: true },
  { code: 3000, name: "Owner capital", type: "EQUITY", normalSide: "CREDIT", isControl: false },
  { code: 3100, name: "Retained earnings", type: "EQUITY", normalSide: "CREDIT", isControl: false },
  { code: 3200, name: "Owner drawings", type: "CONTRA_EQUITY", normalSide: "DEBIT", isControl: false },
  { code: 4000, name: "Sales revenue", type: "REVENUE", normalSide: "CREDIT", isControl: false },
  { code: 4090, name: "Sales returns", type: "CONTRA_REVENUE", normalSide: "DEBIT", isControl: false },
  { code: 4100, name: "Stock adjustment gains", type: "REVENUE", normalSide: "CREDIT", isControl: false },
  { code: 5000, name: "Cost of goods sold", type: "EXPENSE", normalSide: "DEBIT", isControl: false },
  { code: 5100, name: "Stock losses", type: "EXPENSE", normalSide: "DEBIT", isControl: false },
  { code: 5200, name: "Payment fees", type: "EXPENSE", normalSide: "DEBIT", isControl: false },
  { code: 5300, name: "Transport", type: "EXPENSE", normalSide: "DEBIT", isControl: false },
  { code: 5400, name: "Operating expenses", type: "EXPENSE", normalSide: "DEBIT", isControl: false },
  { code: 5500, name: "Depreciation", type: "EXPENSE", normalSide: "DEBIT", isControl: false },
];

/** Account codes that are control accounts (SPEC ★): 1100, 1200, 2100. */
export const CONTROL_ACCOUNT_CODES: readonly number[] = CHART_OF_ACCOUNTS.filter(
  (account) => account.isControl,
).map((account) => account.code);

/** The two customer-subledger control accounts: every line here names a customer. */
export const CUSTOMER_CONTROL_CODES: readonly number[] = [
  ACCOUNT.ACCOUNTS_RECEIVABLE,
  ACCOUNT.CUSTOMER_PREPAYMENTS,
];
