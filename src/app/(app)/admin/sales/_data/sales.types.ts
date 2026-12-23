import type { IsoDate } from "@/lib/shared/dates";

export type PaymentMethod = "CASH" | "EFT" | "ZAPPER";
export type SaleChannel = "SELF_SERVICE" | "ADMIN";

export type CartItem = { productId: string; quantity: number };

export type RecordSaleInput = {
  /** Client-generated UUID (SPEC rule 3). */
  idempotencyKey: string;
  actorId: string;
  channel: SaleChannel;
  /** null only for an admin walk-up sale paid in full right now. */
  customerAccountId: string | null;
  items: CartItem[];
  /** The catalogue version the prices were quoted under (SPEC rule 2: stale → reject). */
  quoteVersion: string;
  /** Set when the whole sale is paid now; the sale and payment post as ONE entry. */
  paidDirectMethod: PaymentMethod | null;
  effectiveDate: IsoDate;
};

export type SaleLineDto = {
  id: string;
  productId: string;
  nameSnapshot: string;
  quantity: number;
  unitPriceCents: number;
  lineTotalCents: number;
  costCents: number;
};

export type SaleDto = {
  id: string;
  customerAccountId: string | null;
  channel: SaleChannel;
  actorId: string;
  totalCents: number;
  costCents: number;
  prepaidAppliedCents: number;
  receivableCents: number;
  paidDirectCents: number;
  paidDirectMethod: PaymentMethod | null;
  idempotencyKey: string;
  requestHash: string;
  effectiveDate: IsoDate;
  postedAt: Date;
  lines: SaleLineDto[];
};

/** What the shop shows and what checkout re-reads: only sellable products. */
export type CatalogueProduct = {
  id: string;
  sku: string;
  name: string;
  size: string;
  category: string;
  priceCents: number;
  lowStockThreshold: number;
  stockQuantity: number;
};

export type RefundTarget = "ACCOUNT" | "CASH_BOX" | "BANK";

export type ReturnLineInput = { saleLineId: string; quantity: number; restocked: boolean };

export type RecordReturnInput = {
  idempotencyKey: string;
  actorId: string;
  saleId: string;
  lines: ReturnLineInput[];
  reason: string;
  refundTo: RefundTarget;
  effectiveDate: IsoDate;
};

export type ReturnDto = {
  id: string;
  saleId: string;
  reason: string;
  refundTo: RefundTarget;
  actorId: string;
  idempotencyKey: string;
  amountCents: number;
  lines: {
    id: string;
    saleLineId: string;
    quantity: number;
    amountCents: number;
    costCents: number;
    restocked: boolean;
  }[];
};
