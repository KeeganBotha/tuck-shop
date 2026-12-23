"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { guard, invalid } from "@/lib/server/action-boundary";
import {
  approvePaymentSchema,
  recordPaymentSchema,
  refundPrepaidSchema,
  rejectPaymentSchema,
} from "./_data/payments.schemas";
import * as paymentsService from "./_data/payments.service";

// Thin entry points (PATTERNS §1, §3): safeParse, ONE service call, shape the
// result. The admin check is in the service. Results carry ids only: the
// page re-reads what it shows.

type Posted = { id: string; entryId: string };

export async function approvePayment(input: unknown): Promise<ActionResult<Posted>> {
  const parsed = approvePaymentSchema.safeParse(input);
  if (!parsed.success) return invalid(z.flattenError(parsed.error).fieldErrors);
  const result = await guard("approvePayment", async () => {
    const { payment, entryId } = await paymentsService.approvePayment(parsed.data);
    return { id: payment.id, entryId };
  });
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function rejectPayment(input: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = rejectPaymentSchema.safeParse(input);
  if (!parsed.success) return invalid(z.flattenError(parsed.error).fieldErrors);
  const result = await guard("rejectPayment", async () => {
    const payment = await paymentsService.rejectPayment(parsed.data);
    return { id: payment.id };
  });
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function recordPayment(input: unknown): Promise<ActionResult<Posted>> {
  const parsed = recordPaymentSchema.safeParse(input);
  if (!parsed.success) return invalid(z.flattenError(parsed.error).fieldErrors);
  const result = await guard("recordPayment", async () => {
    const { payment, entryId } = await paymentsService.recordPayment(parsed.data);
    return { id: payment.id, entryId };
  });
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function refundPrepaid(input: unknown): Promise<ActionResult<Posted>> {
  const parsed = refundPrepaidSchema.safeParse(input);
  if (!parsed.success) return invalid(z.flattenError(parsed.error).fieldErrors);
  const result = await guard("refundPrepaid", async () => {
    const { refund, entryId } = await paymentsService.refundPrepaid(parsed.data);
    return { id: refund.id, entryId };
  });
  if (result.ok) revalidatePath("/", "layout");
  return result;
}
