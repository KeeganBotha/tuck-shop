import { z } from "zod";
import { isoDate, randOrZero, requiredText } from "@/lib/shared/form-schemas";
import { randAmountSchema } from "@/lib/shared/money";
import { CASH_EVENT_KINDS, EXPENSE_CODES } from "./money.types";

const source = z
  .union([z.enum(["CASH_BOX", "BANK", "PAYABLE", "OWNER_PERSONAL"]), z.literal(""), z.null()])
  .transform((value) => (value ? value : null));

/** The form holds every field; which ones apply depends on `kind`, and the engine enforces that. */
export const cashEventSchema = z.strictObject({
  requestId: z.uuid(),
  kind: z.enum(CASH_EVENT_KINDS),
  amount: randAmountSchema,
  fee: randOrZero,
  fromSource: source,
  toSource: source,
  expenseCode: z
    .union([z.number(), z.literal(""), z.null(), z.string().regex(/^\d{4}$/).transform(Number)])
    .transform((value) => (value === "" || value === null ? null : value))
    .pipe(z.union([z.null(), z.number().refine((code) => (EXPENSE_CODES as readonly number[]).includes(code), "Choose an expense account.")])),
  supplierId: z.union([z.uuid(), z.literal(""), z.null()]).transform((value) => (value ? value : null)),
  description: requiredText(200, "Describe the event."),
  date: isoDate("Choose the date it happened."),
});

export type CashEventPayload = z.output<typeof cashEventSchema>;
