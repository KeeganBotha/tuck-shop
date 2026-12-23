import { describe, expect, it } from "vitest";
import { allocatePayment, allocateSale } from "./subledger.engine";
import { paymentLines, saleLines } from "./postings";

// Pure allocation rules (SPEC "Customer subledger") and the posting matrix.

describe("allocateSale", () => {
  it("prepaid first, then the tab within the limit", () => {
    expect(allocateSale({ receivableCents: 0, prepaidCents: 1000, creditLimitCents: 10000 }, 2500)).toEqual({ ok: true, prepaidAppliedCents: 1000, receivableCents: 1500 });
    expect(allocateSale({ receivableCents: 0, prepaidCents: 5000, creditLimitCents: 0 }, 2500)).toEqual({ ok: true, prepaidAppliedCents: 2500, receivableCents: 0 });
    expect(allocateSale({ receivableCents: 2000, prepaidCents: 0, creditLimitCents: 5000 }, 3000)).toEqual({ ok: true, prepaidAppliedCents: 0, receivableCents: 3000 });
  });

  it("rejects the whole sale once A + rest would exceed the limit", () => {
    const over = allocateSale({ receivableCents: 2000, prepaidCents: 0, creditLimitCents: 5000 }, 3001);
    expect(over).toMatchObject({ ok: false, shortfallCents: 1 });
    const prepaidOnly = allocateSale({ receivableCents: 0, prepaidCents: 500, creditLimitCents: 0 }, 2500);
    expect(prepaidOnly).toMatchObject({ ok: false, shortfallCents: 2000 });
    if (!prepaidOnly.ok) expect(prepaidOnly.message).toMatch(/prepaid only/);
    // At the limit: no new debt at all.
    expect(allocateSale({ receivableCents: 5000, prepaidCents: 0, creditLimitCents: 5000 }, 1)).toMatchObject({ ok: false, shortfallCents: 1 });
  });

  it("refuses non-positive or fractional totals", () => {
    expect(() => allocateSale({ receivableCents: 0, prepaidCents: 0, creditLimitCents: 0 }, 0)).toThrow(/positive/);
    expect(() => allocateSale({ receivableCents: 0, prepaidCents: 0, creditLimitCents: 0 }, 12.5)).toThrow(/integer/);
  });
});

describe("allocatePayment", () => {
  it("settles A first and banks the rest as P", () => {
    expect(allocatePayment({ receivableCents: 2500 }, 10000)).toEqual({ receivableSettledCents: 2500, prepaidAddedCents: 7500 });
    expect(allocatePayment({ receivableCents: 2500 }, 1000)).toEqual({ receivableSettledCents: 1000, prepaidAddedCents: 0 });
    expect(allocatePayment({ receivableCents: 0 }, 1000)).toEqual({ receivableSettledCents: 0, prepaidAddedCents: 1000 });
  });
});

describe("posting matrix", () => {
  it("mixed sale R25 with R10 prepaid: Dr 2100 10, 1100 15, 5000 20 / Cr 4000 25, 1200 20", () => {
    const lines = saleLines({ customerAccountId: "c", totalCents: 2500, costCents: 2000, prepaidAppliedCents: 1000, receivableCents: 1500, paidDirectCents: 0, paidDirectCode: null });
    expect(lines.map((line) => `${line.code}:${line.debitCents ?? 0}:${line.creditCents ?? 0}`)).toEqual(["2100:1000:0", "1100:1500:0", "5000:2000:0", "4000:0:2500", "1200:0:2000"]);
    expect(lines.filter((line) => line.customerAccountId).map((line) => line.code)).toEqual([2100, 1100]);
  });

  it("direct cash sale is ONE entry: Dr 1000 25, 5000 20 / Cr 4000 25, 1200 20", () => {
    const lines = saleLines({ customerAccountId: null, totalCents: 2500, costCents: 2000, prepaidAppliedCents: 0, receivableCents: 0, paidDirectCents: 2500, paidDirectCode: 1000 });
    expect(lines.map((line) => `${line.code}:${line.debitCents ?? 0}:${line.creditCents ?? 0}`)).toEqual(["1000:2500:0", "5000:2000:0", "4000:0:2500", "1200:0:2000"]);
  });

  it("verified R100 deposit with R25 owed: Dr 1000 100 / Cr 1100 25, 2100 75", () => {
    const lines = paymentLines({ customerAccountId: "c", fundsCode: 1000, receivableSettledCents: 2500, prepaidAddedCents: 7500 });
    expect(lines.map((line) => `${line.code}:${line.debitCents ?? 0}:${line.creditCents ?? 0}`)).toEqual(["1000:10000:0", "1100:0:2500", "2100:0:7500"]);
  });
});
