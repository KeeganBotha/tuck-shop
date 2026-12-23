import type { IsoDate } from "@/lib/shared/dates";

export type StockMoveType =
  | "OPENING"
  | "RECEIPT"
  | "SALE"
  | "RETURN"
  | "LOSS"
  | "OWNER_WITHDRAWAL"
  | "COUNT_SURPLUS"
  | "COUNT_SHORTAGE";

export type FundsSource = "CASH_BOX" | "BANK" | "ZAPPER_CLEARING" | "PAYABLE" | "OWNER_PERSONAL";

export type PositionDto = {
  productId: string;
  quantity: number;
  valueCents: number;
  version: number;
};

export type MovementDto = {
  id: string;
  productId: string;
  type: StockMoveType;
  quantityDelta: number;
  valueDeltaCents: number;
  effectiveDate: IsoDate;
};

export type ReceiptLineInput = {
  productId: string;
  packs: number;
  unitsPerPack: number;
  /** Invoice cost of the line (non-landed). */
  lineCostCents: number;
};

export type ReceiveStockInput = {
  supplierId: string;
  invoiceRef: string;
  receivedOn: IsoDate;
  fundsSource: FundsSource;
  directCostCents: number;
  lines: ReceiptLineInput[];
  actorId: string;
  idempotencyKey: string;
};

export type ReceiptLineDto = {
  id: string;
  lineNo: number;
  productId: string;
  packs: number;
  unitsPerPack: number;
  quantity: number;
  lineCostCents: number;
  allocatedCostCents: number;
  /** lineCost + allocatedCost: what inventory carries for the line. */
  landedCostCents: number;
  /** Per-unit, rounded half up — for display and supplier comparison only. */
  unitCostCents: number;
  landedUnitCostCents: number;
};

export type ReceiptDto = {
  id: string;
  supplierId: string;
  invoiceRef: string;
  receivedOn: IsoDate;
  fundsSource: FundsSource;
  directCostCents: number;
  totalCents: number;
  idempotencyKey: string;
  lines: ReceiptLineDto[];
};

export type IssueItem = { productId: string; quantity: number };

export type IssueResult = {
  productId: string;
  quantity: number;
  /** Moving-average cost of the units issued. */
  costCents: number;
  movementId: string;
};
