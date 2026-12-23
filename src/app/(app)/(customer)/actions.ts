"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { guard, invalid } from "@/lib/server/action-boundary";
import * as accountService from "./_data/account.service";
import { paymentClaimSchema, purchaseSchema } from "./_data/shop.schemas";
import * as shopService from "./_data/shop.service";

// Thin entry points (PATTERNS §1, §3): safeParse, ONE service call, shape the
// result. Neither action accepts a customer id; the service resolves the
// caller's own account from the session.

export async function recordPurchase(input: unknown): Promise<ActionResult<{ saleId: string }>> {
  const parsed = purchaseSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, message: "That cart could not be read. Reload the shop and try again." };
  }
  const result = await guard("recordPurchase", async () => {
    const receipt = await shopService.recordPurchase(parsed.data);
    return { saleId: receipt.id };
  });
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function submitPaymentClaim(input: unknown): Promise<ActionResult<{ claimId: string }>> {
  const parsed = paymentClaimSchema.safeParse(input);
  if (!parsed.success) return invalid(z.flattenError(parsed.error).fieldErrors);
  const result = await guard("submitPaymentClaim", async () => {
    const claim = await accountService.submitPaymentClaim(parsed.data);
    return { claimId: claim.id };
  });
  if (result.ok) revalidatePath("/", "layout");
  return result;
}
