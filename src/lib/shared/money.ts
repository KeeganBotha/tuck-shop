import { z } from "zod";

// Money is integer ZAR cents everywhere (SPEC "Entities & schema", rule 10).
// This is the ONLY module that converts between cents and rand text; no
// arithmetic on money happens outside integer cents. Shared (no server-only):
// MoneyText renders with it on the client.

/** Zod cap on every amount input: 1 ≤ cents ≤ 10,000,000 (R100 000.00). */
export const MAX_CENTS = 10_000_000;

export const centsSchema = z.number().int().min(1).max(MAX_CENTS);
export const nonNegativeCentsSchema = z.number().int().min(0).max(MAX_CENTS);

/** True for any safe integer; the engine asserts this on every money value it touches. */
export function isCents(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value);
}

export function assertCents(value: number, label = "amount"): number {
  if (!isCents(value)) {
    throw new Error(`${label} must be an integer number of cents, got ${value}`);
  }
  return value;
}

// U+00A0 keeps "R1 250.00" on one line; the spec's "space" separator.
const THOUSANDS_SEPARATOR = " ";

/**
 * "R25.00", "R1 250.00", "-R25.00" (SPEC decision 2026-12-14: period decimal,
 * space thousands, never Intl's "R 25,00"). Integer cents in, text out.
 */
export function formatZAR(cents: number): string {
  assertCents(cents, "cents");
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  const rand = Math.floor(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, THOUSANDS_SEPARATOR);
  const minor = (abs % 100).toString().padStart(2, "0");
  return `${sign}R${rand}.${minor}`;
}

/**
 * Rand text → cents, or null when it is not an amount. A period is ALWAYS the
 * decimal mark ("12.50", "1,250.00"); a comma is the decimal mark only when it
 * is the last separator and 1–2 digits follow ("12,50"); otherwise commas are
 * thousands separators between 3-digit groups ("12,345"). Spaces are ignored
 * ("R 1 250.00"). Rejects more than two decimals, signs, and anything else.
 */
export function parseRandToCents(input: string): number | null {
  const text = input
    .trim()
    .replace(/^r/i, "")
    .replace(/[\s\u00A0\u202F]/g, "");
  if (text === "") return null;

  let whole: string;
  let decimals = "";
  const dot = text.indexOf(".");
  if (dot !== -1) {
    if (text.indexOf(".", dot + 1) !== -1) return null;
    whole = text.slice(0, dot);
    decimals = text.slice(dot + 1);
    if (!/^\d{1,2}$/.test(decimals)) return null;
  } else {
    const lastComma = text.lastIndexOf(",");
    const tail = lastComma === -1 ? "" : text.slice(lastComma + 1);
    if (lastComma !== -1 && /^\d{1,2}$/.test(tail)) {
      whole = text.slice(0, lastComma);
      decimals = tail;
    } else {
      whole = text;
    }
  }

  if (whole.includes(",") && !/^\d{1,3}(,\d{3})+$/.test(whole)) return null;
  const digits = whole.replace(/,/g, "");
  if (!/^\d+$/.test(digits)) return null;

  const cents = Number(digits) * 100 + Number(decimals.padEnd(2, "0"));
  return Number.isSafeInteger(cents) ? cents : null;
}

/**
 * Form-facing amount schema (UI.md §7 idempotency): accepts the cents number
 * a previous parse produced, or the rand text a control holds, and always
 * outputs cents. Re-parsing its own output is a no-op.
 */
export const randAmountSchema = z.union([
  centsSchema,
  z
    .string()
    .transform((text, ctx) => {
      const cents = parseRandToCents(text);
      if (cents === null) {
        ctx.addIssue({ code: "custom", message: "Enter an amount like 12.50" });
        return z.NEVER;
      }
      return cents;
    })
    .pipe(centsSchema),
]);
