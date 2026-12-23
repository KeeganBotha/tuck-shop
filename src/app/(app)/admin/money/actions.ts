"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { guard, invalid } from "@/lib/server/action-boundary";
import { cashEventSchema } from "./_data/money.schemas";
import * as moneyService from "./_data/money.service";

export async function recordCashEvent(input: unknown): Promise<ActionResult<{ eventId: string; entryId: string }>> {
  const parsed = cashEventSchema.safeParse(input);
  if (!parsed.success) return invalid(z.flattenError(parsed.error).fieldErrors);
  const result = await guard("recordCashEvent", () => moneyService.recordCashEvent(parsed.data));
  if (result.ok) revalidatePath("/admin", "layout");
  return result;
}
