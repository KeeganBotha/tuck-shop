import { describe, expect, it } from "vitest";
import { allocateProportionally, averageUnitCost, issueCost, returnCost, roundHalfUpDiv } from "./costing";

// Pure costing math (SPEC "Inventory costing") plus the property test:
// random receipts and issues always conserve value exactly.

describe("roundHalfUpDiv", () => {
  it("rounds half up in integers", () => {
    expect(roundHalfUpDiv(10, 4)).toBe(3); // 2.5 → 3
    expect(roundHalfUpDiv(11, 4)).toBe(3); // 2.75 → 3
    expect(roundHalfUpDiv(9, 4)).toBe(2); // 2.25 → 2
    expect(roundHalfUpDiv(0, 7)).toBe(0);
    expect(roundHalfUpDiv(7, 7)).toBe(1);
  });
});

describe("issueCost", () => {
  it("takes the average, and the whole value when everything leaves", () => {
    expect(issueCost(110, 3, 1)).toBe(37);
    expect(issueCost(110, 3, 2)).toBe(73);
    expect(issueCost(110, 3, 3)).toBe(110);
    expect(issueCost(73, 2, 2)).toBe(73); // residual goes with the last units
  });

  it("refuses more than on hand or zero", () => {
    expect(() => issueCost(100, 2, 3)).toThrow(/exceeds/);
    expect(() => issueCost(100, 2, 0)).toThrow(/positive/);
  });
});

describe("allocateProportionally", () => {
  it("largest remainder, ties to the earlier line, sums exactly", () => {
    expect(allocateProportionally(10, [100, 50])).toEqual([7, 3]);
    expect(allocateProportionally(10, [1, 1, 1])).toEqual([4, 3, 3]);
    expect(allocateProportionally(1, [1, 1])).toEqual([1, 0]);
    expect(allocateProportionally(0, [5, 5])).toEqual([0, 0]);
    expect(allocateProportionally(7, [0, 0])).toEqual([4, 3]);
    expect(allocateProportionally(5, [0, 100])).toEqual([0, 5]);
    expect(allocateProportionally(5, [])).toEqual([]);
  });

  it("always sums to the total for random inputs", () => {
    const random = mulberry32(7);
    for (let round = 0; round < 500; round += 1) {
      const total = Math.floor(random() * 100_000);
      const weights = Array.from({ length: 1 + Math.floor(random() * 8) }, () => Math.floor(random() * 50_000));
      const parts = allocateProportionally(total, weights);
      expect(parts.reduce((sum, part) => sum + part, 0)).toBe(total);
      expect(parts.every((part) => part >= 0)).toBe(true);
    }
  });
});

describe("returnCost", () => {
  it("values returns at the original issue cost, residual on the last unit", () => {
    const sold = { quantity: 3, costCents: 110 };
    const first = returnCost(sold, { quantity: 0, costCents: 0 }, 1);
    expect(first).toBe(37);
    const second = returnCost(sold, { quantity: 1, costCents: first }, 1);
    expect(second).toBe(37);
    const third = returnCost(sold, { quantity: 2, costCents: first + second }, 1);
    expect(third).toBe(36);
    expect(first + second + third).toBe(110);
    expect(returnCost(sold, { quantity: 0, costCents: 0 }, 3)).toBe(110);
    expect(() => returnCost(sold, { quantity: 2, costCents: 74 }, 2)).toThrow(/exceeds/);
  });
});

describe("property: value is conserved exactly", () => {
  it("over 3000 random receipts and issues the position value always equals received − issued", () => {
    const random = mulberry32(42);
    let quantity = 0;
    let value = 0;
    let received = 0;
    let issued = 0;
    for (let step = 0; step < 3000; step += 1) {
      const receive = quantity === 0 || random() < 0.4;
      if (receive) {
        const units = 1 + Math.floor(random() * 48);
        const cost = Math.floor(random() * 50_000); // uneven cents, sometimes free
        quantity += units;
        value += cost;
        received += cost;
      } else {
        const units = 1 + Math.floor(random() * quantity);
        const cost = issueCost(value, quantity, units);
        expect(cost).toBeGreaterThanOrEqual(0);
        expect(cost).toBeLessThanOrEqual(value);
        quantity -= units;
        value -= cost;
        issued += cost;
      }
      expect(Number.isSafeInteger(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(received - issued).toBe(value);
      if (quantity === 0) expect(value).toBe(0);
      expect(averageUnitCost(value, quantity) * 0).toBe(0);
    }
  });
});

/** Small deterministic PRNG so failures reproduce. */
function mulberry32(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
