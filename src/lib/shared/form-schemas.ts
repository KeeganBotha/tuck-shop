import { z } from "zod";
import { ISO_DATE_PATTERN } from "./dates";
import { MAX_CENTS, parseRandToCents } from "./money";

// Field schemas shared by every form. Each accepts what the control holds (a
// string) AND its own output, so a schema's output parses back to itself:
// zodResolver hands the action the transformed payload and the action parses
// it again (UI.md §7, idempotent transforms).

/** Optional free text: `""`, `null` and missing all become `null`. */
export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep this under ${max} characters.`)
    .nullish()
    .transform((value) => (value ? value : null));

export const requiredText = (max: number, message: string) =>
  z.string().trim().min(1, message).max(max, `Keep this under ${max} characters.`);

/** A whole number typed into a text input, or already a number. */
export const wholeNumber = (min: number, max: number, message: string) =>
  z
    .union([
      z.number(),
      z
        .string()
        .trim()
        .regex(/^\d{1,9}$/, message)
        .transform(Number),
    ])
    .pipe(z.number().int(message).min(min, message).max(max, message));

/** A rand amount that may be zero ("0", "0.00" or empty), as cents. */
export const randOrZero = z
  .union([
    z.number(),
    z.string().transform((text, ctx) => {
      const trimmed = text.trim();
      if (trimmed === "" || /^0+([.,]0{1,2})?$/.test(trimmed)) return 0;
      const cents = parseRandToCents(trimmed);
      if (cents === null) {
        ctx.addIssue({ code: "custom", message: "Enter an amount like 12.50" });
        return z.NEVER;
      }
      return cents;
    }),
  ])
  .pipe(z.number().int().min(0, "Enter zero or more.").max(MAX_CENTS, "That is more than R100 000."));

/** A rand amount or nothing: empty text and `null` become `null`. */
export const optionalRand = z
  .union([
    z.number(),
    z.null(),
    z.string().transform((text, ctx) => {
      const trimmed = text.trim();
      if (trimmed === "") return null;
      const cents = parseRandToCents(trimmed);
      if (cents === null) {
        ctx.addIssue({ code: "custom", message: "Enter an amount like 12.50, or leave it empty." });
        return z.NEVER;
      }
      return cents;
    }),
  ])
  .pipe(z.number().int().min(1, "A price must be more than zero.").max(MAX_CENTS, "That is more than R100 000.").nullable());

export const isoDate = (message: string) => z.string().regex(ISO_DATE_PATTERN, message);
