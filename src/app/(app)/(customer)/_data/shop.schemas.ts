import { z } from "zod";
import { ISO_DATE_PATTERN } from "@/lib/shared/dates";
import { randAmountSchema } from "@/lib/shared/money";

// The client decides nothing financial (SPEC rule 1): a purchase is product
// ids, quantities, the quote it was shown and a request id. Strict objects
// reject every other key, so a price, a customer id or an actor cannot be
// sent at all.

export const purchaseSchema = z.strictObject({
  requestId: z.uuid(),
  quoteVersion: z.string().min(1).max(128),
  items: z
    .array(
      z.strictObject({
        productId: z.uuid(),
        quantity: z.number().int().min(1, "Quantities start at 1.").max(999),
      }),
    )
    .min(1, "Your cart is empty.")
    .max(50),
});

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep this under ${max} characters.`)
    .nullish()
    .transform((value) => (value ? value : null));

export const paymentClaimSchema = z.strictObject({
  requestId: z.uuid(),
  method: z.enum(["CASH", "EFT", "ZAPPER"]),
  amount: randAmountSchema,
  reference: optionalText(80),
  paidOn: z.string().regex(ISO_DATE_PATTERN, "Choose the date you paid."),
  note: optionalText(500),
});

/** Route param for /receipts/[saleId]: client input like any other (PATTERNS §3). */
export const receiptIdSchema = z.uuid();

export type PurchasePayload = z.output<typeof purchaseSchema>;
export type PaymentClaimPayload = z.output<typeof paymentClaimSchema>;
