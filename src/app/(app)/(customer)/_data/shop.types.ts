import type { IsoDate } from "@/lib/shared/dates";

// What a CUSTOMER may see (SPEC roles): their own records only, and never
// cost, profit, other customers or accounting internals. These DTOs are
// built field by field from the engine's rows, so a cost column cannot ride
// along by accident.

export type ShopProduct = {
  id: string;
  name: string;
  size: string;
  category: string;
  priceCents: number;
  /** Units a customer could take right now. */
  available: number;
  /** At or under the low-stock threshold, but not out. */
  runningLow: boolean;
};

export type Storefront = {
  products: ShopProduct[];
  /** Echoed back at checkout; a price change makes it stale (SPEC rule 2). */
  quoteVersion: string;
};

export type Balance = {
  /** Positive = prepaid credit, negative = owes (the customer-facing sign). */
  balanceCents: number;
  prepaidCents: number;
  owedCents: number;
  creditLimitCents: number;
  /** What the customer can still take: prepaid credit plus unused tab. */
  buyingPowerCents: number;
};

export type Receipt = {
  id: string;
  date: IsoDate;
  postedAt: Date;
  totalCents: number;
  /** How the purchase was funded. */
  fromPrepaidCents: number;
  onTabCents: number;
  paidNowCents: number;
  lines: { name: string; quantity: number; unitPriceCents: number; lineTotalCents: number }[];
};

export type PaymentClaim = {
  id: string;
  method: "CASH" | "EFT" | "ZAPPER";
  amountCents: number;
  reference: string | null;
  date: IsoDate;
  status: "PENDING" | "VERIFIED" | "REJECTED";
  /** Why the owner rejected it, when they did. */
  decisionReason: string | null;
};
