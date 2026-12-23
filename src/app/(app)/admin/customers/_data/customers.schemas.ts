import { z } from "zod";
import { MAX_CENTS, parseRandToCents } from "@/lib/shared/money";

// Strict objects everywhere: an unknown key is a rejected request, so no
// field can be smuggled into a write (SPEC rule 1).

export const inviteCustomerSchema = z.strictObject({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email("Enter the Google email address they sign in with.").max(254)),
  displayName: z.string().trim().min(1, "Enter a name.").max(80, "Keep the name under 80 characters."),
});

/** A credit limit may be zero (prepaid only), unlike every other amount. Idempotent per UI.md §7. */
const creditLimitCents = z.union([
  z.number().int().min(0).max(MAX_CENTS),
  z
    .string()
    .transform((text, ctx) => {
      const trimmed = text.trim();
      const cents = trimmed === "" || /^0+([.,]0{1,2})?$/.test(trimmed) ? 0 : parseRandToCents(trimmed);
      if (cents === null) {
        ctx.addIssue({ code: "custom", message: "Enter an amount like 150 or 150.00" });
        return z.NEVER;
      }
      return cents;
    })
    .pipe(z.number().int().min(0).max(MAX_CENTS, "The limit cannot be more than R100 000.")),
]);

export const setCreditLimitSchema = z.strictObject({
  customerAccountId: z.uuid(),
  creditLimit: creditLimitCents,
});

export const setCustomerStatusSchema = z.strictObject({
  customerAccountId: z.uuid(),
  status: z.enum(["ACTIVE", "DISABLED"]),
});

export const resolveRequestSchema = z.strictObject({
  requestId: z.uuid(),
  outcome: z.enum(["RESOLVED", "DECLINED"]),
  resolution: z.string().trim().min(1, "Tell the customer what you did, or why not.").max(500, "Keep this under 500 characters."),
});

export type ResolveRequestInput = z.output<typeof resolveRequestSchema>;
export type InviteCustomerInput = z.output<typeof inviteCustomerSchema>;
export type SetCreditLimitInput = z.output<typeof setCreditLimitSchema>;
export type SetCustomerStatusInput = z.output<typeof setCustomerStatusSchema>;
