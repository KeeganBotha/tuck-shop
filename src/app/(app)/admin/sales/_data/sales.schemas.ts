import { z } from "zod";
import { requiredText, wholeNumber } from "@/lib/shared/form-schemas";

// Strict objects (SPEC rule 1). Even the owner's form sends no price: the
// server prices every sale from the catalogue and rejects a stale quote.

export const manualSaleSchema = z.strictObject({
  requestId: z.uuid(),
  quoteVersion: z.string().min(1).max(128),
  /** "" or "walk-up" = a buyer with no account. */
  customerAccountId: z
    .union([z.uuid(), z.literal(""), z.literal("walk-up"), z.null()])
    .transform((value) => (value && value !== "walk-up" ? value : null)),
  /** ACCOUNT = prepaid credit first, then the tab. Anything else is paid in full now. */
  paidWith: z.enum(["ACCOUNT", "CASH", "EFT", "ZAPPER"]),
  items: z
    .array(z.strictObject({ productId: z.uuid("Choose a product."), quantity: wholeNumber(1, 999, "Enter how many.") }))
    .min(1, "Add at least one item.")
    .max(50),
});

export const saleReturnSchema = z.strictObject({
  requestId: z.uuid(),
  saleId: z.uuid(),
  refundTo: z.enum(["ACCOUNT", "CASH_BOX", "BANK"]),
  reason: requiredText(200, "Say why the goods came back."),
  lines: z
    .array(
      z.strictObject({
        saleLineId: z.uuid(),
        /** 0 = this line is not being returned. */
        quantity: wholeNumber(0, 999, "Enter a whole number."),
        /** False = the goods cannot be sold again; their cost becomes a stock loss. */
        restocked: z.boolean(),
      }),
    )
    .min(1)
    .max(50),
});

export type ManualSalePayload = z.output<typeof manualSaleSchema>;
export type SaleReturnPayload = z.output<typeof saleReturnSchema>;
