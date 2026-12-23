"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { guard, invalid } from "@/lib/server/action-boundary";
import { manualSaleSchema, saleReturnSchema } from "./_data/sales.schemas";
import * as salesService from "./_data/sales.service";

export async function recordManualSale(input: unknown): Promise<ActionResult<{ saleId: string; entryId: string }>> {
  const parsed = manualSaleSchema.safeParse(input);
  if (!parsed.success) return invalid(z.flattenError(parsed.error).fieldErrors);
  const result = await guard("recordManualSale", () => salesService.recordManualSale(parsed.data));
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function recordSaleReturn(input: unknown): Promise<ActionResult<{ returnId: string; entryId: string }>> {
  const parsed = saleReturnSchema.safeParse(input);
  if (!parsed.success) return invalid(z.flattenError(parsed.error).fieldErrors);
  const result = await guard("recordSaleReturn", () => salesService.recordSaleReturn(parsed.data));
  if (result.ok) revalidatePath("/", "layout");
  return result;
}
