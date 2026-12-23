"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { guard, invalid } from "@/lib/server/action-boundary";
import { reverseEntrySchema } from "./_data/accounting.schemas";
import * as accountingService from "./_data/accounting.service";

export async function reverseJournalEntry(input: unknown): Promise<ActionResult<{ reversalId: string }>> {
  const parsed = reverseEntrySchema.safeParse(input);
  if (!parsed.success) return invalid(z.flattenError(parsed.error).fieldErrors);
  const result = await guard("reverseJournalEntry", () => accountingService.reverseJournalEntry(parsed.data));
  if (result.ok) revalidatePath("/", "layout");
  return result;
}
