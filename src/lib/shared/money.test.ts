import { describe, expect, it } from "vitest";
import { MAX_CENTS, formatZAR, parseRandToCents, randAmountSchema } from "./money";

const NBSP = " ";

describe("formatZAR", () => {
  it("renders cents as R with a period decimal and a space thousands separator", () => {
    expect(formatZAR(0)).toBe("R0.00");
    expect(formatZAR(5)).toBe("R0.05");
    expect(formatZAR(2500)).toBe("R25.00");
    expect(formatZAR(125000)).toBe(`R1${NBSP}250.00`);
    expect(formatZAR(123456789)).toBe(`R1${NBSP}234${NBSP}567.89`);
    expect(formatZAR(-2500)).toBe("-R25.00");
  });

  it("refuses non-integer input", () => {
    expect(() => formatZAR(12.5)).toThrow(/integer/);
    expect(() => formatZAR(Number.NaN)).toThrow(/integer/);
  });
});

describe("parseRandToCents", () => {
  it("accepts the ways people type rand", () => {
    expect(parseRandToCents("12")).toBe(1200);
    expect(parseRandToCents("12.5")).toBe(1250);
    expect(parseRandToCents("12.50")).toBe(1250);
    expect(parseRandToCents("12,50")).toBe(1250);
    expect(parseRandToCents("R 12.50")).toBe(1250);
    expect(parseRandToCents("r12.50")).toBe(1250);
    expect(parseRandToCents(`R1${NBSP}250.00`)).toBe(125000);
    expect(parseRandToCents("1 250")).toBe(125000);
    expect(parseRandToCents("1,250.00")).toBe(125000);
    expect(parseRandToCents("12,345")).toBe(1234500);
    expect(parseRandToCents("12,34")).toBe(1234);
    expect(parseRandToCents("1,250,50")).toBe(125050);
    expect(parseRandToCents("0.05")).toBe(5);
  });

  it("rejects what is not an amount", () => {
    for (const bad of ["", " ", "abc", "12.345", "-12", "+12", "12..5", "1,2,3", "12,50.00", "1.2.3", "R", "12.5.0", "12,", ".5", "1.250.00"]) {
      expect(parseRandToCents(bad), bad).toBeNull();
    }
  });
});

describe("randAmountSchema", () => {
  it("parses text to cents and is idempotent on its own output", () => {
    const first = randAmountSchema.parse("12.50");
    expect(first).toBe(1250);
    expect(randAmountSchema.parse(first)).toBe(1250);
  });

  it("enforces the 1 ≤ cents ≤ 10,000,000 cap on both branches", () => {
    expect(randAmountSchema.safeParse("0").success).toBe(false);
    expect(randAmountSchema.safeParse("100000.01").success).toBe(false);
    expect(randAmountSchema.safeParse(MAX_CENTS).success).toBe(true);
    expect(randAmountSchema.safeParse(MAX_CENTS + 1).success).toBe(false);
    expect(randAmountSchema.safeParse(12.5).success).toBe(false);
    expect(randAmountSchema.safeParse("nope").success).toBe(false);
  });
});
