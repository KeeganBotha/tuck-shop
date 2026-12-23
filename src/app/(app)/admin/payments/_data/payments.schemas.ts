import { z } from "zod";
import { randAmountSchema } from "@/lib/shared/money";

// Strict objects: an unknown key is a rejected request (SPEC rule 1). No
// schema here carries an actor, a status or a date: the service supplies
// those from the session and the clock.

/** Optional free text. `""`, `null` and missing all become `null`, so the transform is idempotent (UI.md §7). */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep this under ${max} characters.`)
    .nullish()
    .transform((value) => (value ? value : null));

export const approvePaymentSchema = z.strictObject({
  paymentId: z.uuid(),
  externalRef: optionalText(120),
});

export const rejectPaymentSchema = z.strictObject({
  paymentId: z.uuid(),
  reason: z.string().trim().min(1, "Tell the customer why the claim was rejected.").max(500),
});

export const recordPaymentSchema = z.strictObject({
  requestId: z.uuid(),
  customerAccountId: z.uuid(),
  method: z.enum(["CASH", "EFT", "ZAPPER"]),
  amount: randAmountSchema,
  externalRef: optionalText(120),
  note: optionalText(500),
});

export const refundPrepaidSchema = z.strictObject({
  requestId: z.uuid(),
  customerAccountId: z.uuid(),
  amount: randAmountSchema,
  paidFrom: z.enum(["CASH_BOX", "BANK"]),
  reason: z.string().trim().min(1, "Say why the credit is being paid out.").max(500),
});

export type ApprovePaymentPayload = z.output<typeof approvePaymentSchema>;
export type RejectPaymentPayload = z.output<typeof rejectPaymentSchema>;
export type RecordPaymentPayload = z.output<typeof recordPaymentSchema>;
export type RefundPrepaidPayload = z.output<typeof refundPrepaidSchema>;
