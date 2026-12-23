"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { guard, invalid } from "@/lib/server/action-boundary";
import { settingsSchema } from "./_data/settings.schemas";
import * as settingsService from "./_data/settings.service";

export async function updateSettings(input: unknown): Promise<ActionResult<null>> {
  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) return invalid(z.flattenError(parsed.error).fieldErrors);
  const result = await guard("updateSettings", async () => {
    await settingsService.updateSettings(parsed.data);
    return null;
  });
  if (result.ok) revalidatePath("/", "layout");
  return result;
}
