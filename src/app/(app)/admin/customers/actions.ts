"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { guard, invalid } from "@/lib/server/action-boundary";
import {
  inviteCustomerSchema,
  resolveRequestSchema,
  setCreditLimitSchema,
  setCustomerStatusSchema,
} from "./_data/customers.schemas";
import * as customersService from "./_data/customers.service";
import type { CustomerDto } from "./_data/customers.types";

// Thin entry points (PATTERNS §1, §3): safeParse, ONE service call, shape the
// result. The admin check is in the service, not here.

export async function inviteCustomer(input: unknown): Promise<ActionResult<CustomerDto>> {
  const parsed = inviteCustomerSchema.safeParse(input);
  if (!parsed.success) return invalid(z.flattenError(parsed.error).fieldErrors);
  const result = await guard("inviteCustomer", () => customersService.inviteCustomer(parsed.data));
  if (result.ok) revalidatePath("/admin", "layout");
  return result;
}

export async function setCreditLimit(input: unknown): Promise<ActionResult<CustomerDto>> {
  const parsed = setCreditLimitSchema.safeParse(input);
  if (!parsed.success) return invalid(z.flattenError(parsed.error).fieldErrors);
  const result = await guard("setCreditLimit", () => customersService.setCreditLimit(parsed.data));
  if (result.ok) revalidatePath("/admin", "layout");
  return result;
}

export async function setCustomerStatus(input: unknown): Promise<ActionResult<CustomerDto>> {
  const parsed = setCustomerStatusSchema.safeParse(input);
  if (!parsed.success) return invalid(z.flattenError(parsed.error).fieldErrors);
  const result = await guard("setCustomerStatus", () => customersService.setCustomerStatus(parsed.data));
  if (result.ok) revalidatePath("/admin", "layout");
  return result;
}

export async function resolveCorrectionRequest(input: unknown): Promise<ActionResult<null>> {
  const parsed = resolveRequestSchema.safeParse(input);
  if (!parsed.success) return invalid(z.flattenError(parsed.error).fieldErrors);
  const result = await guard("resolveCorrectionRequest", async () => {
    await customersService.resolveCorrectionRequest(parsed.data);
    return null;
  });
  if (result.ok) revalidatePath("/", "layout");
  return result;
}
