import { assertCents } from "@/lib/shared/money";

// Inventory costing arithmetic (SPEC "Inventory costing"): perpetual moving
// weighted average in exact integer cents. Pure functions, property-tested:
// Σ issue costs + remaining value = original value, always and exactly.

/** roundHalfUp(numerator / denominator) in integers; denominator > 0. */
export function roundHalfUpDiv(numerator: number, denominator: number): number {
  assertCents(numerator, "numerator");
  assertCents(denominator, "denominator");
  if (denominator <= 0) throw new Error("denominator must be positive");
  if (numerator < 0) throw new Error("numerator must be non-negative");
  return Math.floor((2 * numerator + denominator) / (2 * denominator));
}

/**
 * Cost of issuing `quantity` units from a position holding `onHand` units
 * worth `valueCents`. Issuing everything takes the whole value, so the
 * rounding residual always leaves with the last unit.
 */
export function issueCost(valueCents: number, onHand: number, quantity: number): number {
  assertCents(valueCents, "valueCents");
  assertCents(onHand, "onHand");
  assertCents(quantity, "quantity");
  if (quantity <= 0) throw new Error("quantity must be positive");
  if (quantity > onHand) throw new Error("quantity exceeds stock on hand");
  if (quantity === onHand) return valueCents;
  return roundHalfUpDiv(valueCents * quantity, onHand);
}

/** Current average unit cost of a position (0 when empty). Used to value count surpluses. */
export function averageUnitCost(valueCents: number, onHand: number): number {
  if (onHand <= 0) return 0;
  return roundHalfUpDiv(valueCents, onHand);
}

/**
 * Split `total` across lines in proportion to `weights` with the largest-
 * remainder method; ties go to the earlier line. The parts always sum to
 * `total` exactly. All-zero weights split equally.
 */
export function allocateProportionally(total: number, weights: number[]): number[] {
  assertCents(total, "total");
  if (total < 0) throw new Error("total must be non-negative");
  if (weights.length === 0) return [];
  const effective = weights.every((weight) => weight === 0) ? weights.map(() => 1) : weights;
  const weightSum = effective.reduce((sum, weight) => sum + weight, 0);

  const floors: number[] = [];
  const remainders: { index: number; remainder: number }[] = [];
  let allocated = 0;
  effective.forEach((weight, index) => {
    const exact = total * weight; // integer; divided below
    const floor = Math.floor(exact / weightSum);
    floors.push(floor);
    allocated += floor;
    remainders.push({ index, remainder: exact - floor * weightSum });
  });

  // Hand the leftover cents to the largest remainders, earlier line first on ties.
  remainders.sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (let leftover = total - allocated, i = 0; leftover > 0; leftover -= 1, i += 1) {
    floors[remainders[i % remainders.length]!.index] += 1;
  }
  return floors;
}

/**
 * Cost of returning `quantity` units of a sale line that issued `soldQuantity`
 * units at `soldCostCents` (the ORIGINAL issue cost, pro rata — never today's
 * average). The final unit carries the residual so cumulative returns of the
 * whole line give back exactly the original cost.
 */
export function returnCost(
  sold: { quantity: number; costCents: number },
  alreadyReturned: { quantity: number; costCents: number },
  quantity: number,
): number {
  if (quantity <= 0) throw new Error("quantity must be positive");
  const remaining = sold.quantity - alreadyReturned.quantity;
  if (quantity > remaining) throw new Error("return exceeds the quantity sold");
  if (quantity === remaining) return sold.costCents - alreadyReturned.costCents;
  return roundHalfUpDiv(sold.costCents * quantity, sold.quantity);
}
