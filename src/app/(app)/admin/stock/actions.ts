"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { guard, invalid } from "@/lib/server/action-boundary";
import {
  countIdSchema,
  createProductSchema,
  productIdSchema,
  receiveStockSchema,
  stockAdjustmentSchema,
  stockCountSchema,
  updateProductSchema,
} from "./_data/stock.schemas";
import * as stockService from "./_data/stock.service";

// Thin entry points (PATTERNS §1, §3): safeParse, ONE service call, shape the
// result. The admin check is in the service.

const BAD_REQUEST = "That request could not be read. Reload the page and try again.";

function refresh<T>(result: ActionResult<T>): ActionResult<T> {
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function createProduct(input: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = createProductSchema.safeParse(input);
  if (!parsed.success) return invalid(z.flattenError(parsed.error).fieldErrors);
  return refresh(await guard("createProduct", async () => ({ id: (await stockService.createProduct(parsed.data)).id })));
}

export async function updateProduct(input: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = updateProductSchema.safeParse(input);
  if (!parsed.success) return invalid(z.flattenError(parsed.error).fieldErrors);
  return refresh(await guard("updateProduct", async () => ({ id: (await stockService.updateProduct(parsed.data)).id })));
}

export async function archiveProduct(input: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = productIdSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: BAD_REQUEST };
  return refresh(await guard("archiveProduct", async () => ({ id: (await stockService.archiveProduct(parsed.data.id)).id })));
}

export async function receiveStock(input: unknown): Promise<ActionResult<{ receiptId: string; entryId: string }>> {
  const parsed = receiveStockSchema.safeParse(input);
  if (!parsed.success) return invalid(z.flattenError(parsed.error).fieldErrors);
  return refresh(await guard("receiveStock", () => stockService.receiveStockReceipt(parsed.data)));
}

export async function recordStockAdjustment(input: unknown): Promise<ActionResult<{ entryId: string | null }>> {
  const parsed = stockAdjustmentSchema.safeParse(input);
  if (!parsed.success) return invalid(z.flattenError(parsed.error).fieldErrors);
  return refresh(await guard("recordStockAdjustment", () => stockService.recordStockAdjustment(parsed.data)));
}

export async function saveStockCount(input: unknown): Promise<ActionResult<{ countId: string }>> {
  const parsed = stockCountSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Enter a whole number for every product you counted." };
  return refresh(await guard("saveStockCount", () => stockService.saveStockCount(parsed.data)));
}

export async function approveStockCount(input: unknown): Promise<ActionResult<{ shortages: number; surpluses: number }>> {
  const parsed = countIdSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: BAD_REQUEST };
  return refresh(await guard("approveStockCount", () => stockService.approveStockCount(parsed.data.countId)));
}

export async function discardStockCount(input: unknown): Promise<ActionResult<null>> {
  const parsed = countIdSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: BAD_REQUEST };
  return refresh(
    await guard("discardStockCount", async () => {
      await stockService.discardStockCount(parsed.data.countId);
      return null;
    }),
  );
}
