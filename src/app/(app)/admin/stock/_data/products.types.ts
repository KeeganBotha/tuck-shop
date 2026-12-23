import type { IsoDate } from "@/lib/shared/dates";

/** The closed list of product categories (SPEC schema). */
export const PRODUCT_CATEGORIES = ["DRINKS", "SNACKS"] as const;
export type ProductCategory = (typeof PRODUCT_CATEGORIES)[number];
export const CATEGORY_LABEL: Record<ProductCategory, string> = { DRINKS: "Drinks", SNACKS: "Snacks" };

/** A product as the owner sees it: price, stock on hand and what that stock cost. */
export type ProductAdminDto = {
  id: string;
  sku: string;
  name: string;
  size: string;
  category: string;
  priceCents: number | null;
  lowStockThreshold: number;
  active: boolean;
  archived: boolean;
  quantity: number;
  /** Carrying value of the stock on hand (moving average). */
  valueCents: number;
};

/** The most recent receipt of a product: what it last cost, and from whom. */
export type LastCost = {
  productId: string;
  supplierName: string;
  receivedOn: IsoDate;
  unitsPerPack: number;
  /** Per unit, invoice cost only. */
  unitCostCents: number;
  /** Per unit, including the share of transport and other direct costs. */
  landedUnitCostCents: number;
};

export type ReceiptSummary = {
  id: string;
  supplierName: string;
  invoiceRef: string;
  receivedOn: IsoDate;
  totalCents: number;
  lineCount: number;
  entryId: string | null;
};

export type CountLine = { productId: string; name: string; expected: number; counted: number; reason: string };
export type CountStatus = "DRAFT" | "APPROVED" | "DISCARDED";
export type StockCountDto = { id: string; countedOn: IsoDate; status: CountStatus; lines: CountLine[] };
