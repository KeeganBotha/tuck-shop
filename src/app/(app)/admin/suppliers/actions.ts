"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { guard, invalid } from "@/lib/server/action-boundary";
import { createSupplierSchema, updateSupplierSchema } from "./_data/suppliers.schemas";
import * as suppliersService from "./_data/suppliers.service";

export async function createSupplier(input: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = createSupplierSchema.safeParse(input);
  if (!parsed.success) return invalid(z.flattenError(parsed.error).fieldErrors);
  const result = await guard("createSupplier", async () => ({ id: (await suppliersService.createSupplier(parsed.data)).id }));
  if (result.ok) revalidatePath("/admin", "layout");
  return result;
}

export async function updateSupplier(input: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = updateSupplierSchema.safeParse(input);
  if (!parsed.success) return invalid(z.flattenError(parsed.error).fieldErrors);
  const result = await guard("updateSupplier", async () => ({ id: (await suppliersService.updateSupplier(parsed.data)).id }));
  if (result.ok) revalidatePath("/admin", "layout");
  return result;
}
