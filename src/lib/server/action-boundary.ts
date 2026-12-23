import "server-only";
import { unstable_rethrow } from "next/navigation";
import type { ActionResult } from "@/lib/action-result";
import { config } from "./config";
import { isDomainError } from "./domain-error";

// The action boundary (PATTERNS §4). Services throw `DomainError` for a
// broken business rule and anything else for a real fault; an action runs
// its one service call through `guard`, which turns the first into
// `{ ok: false, message }` (the message was written for the person who
// caused it) and the second into a generic message. Nothing raw reaches the
// client.

export const GENERIC_ERROR = "Something went wrong on our side. Try again.";

export async function guard<T>(label: string, run: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await run() };
  } catch (error) {
    unstable_rethrow(error); // redirects and notFound() are control flow, not failures
    if (isDomainError(error)) return { ok: false, message: error.message };
    // SPEC rule 12: the log names the action and the kind of fault only.
    // Error messages can quote row values, so they stay out of the log.
    const name = error instanceof Error ? error.name : typeof error;
    const code = typeof (error as { code?: unknown })?.code === "string" ? (error as { code: string }).code : "";
    console.error(`[action] ${label} failed: ${name}${code ? ` ${code}` : ""}`);
    if (config.NODE_ENV === "development") console.error(error);
    return { ok: false, message: GENERIC_ERROR };
  }
}

/** Zod field errors in the `ActionResult` shape. */
export function invalid(fieldErrors: Record<string, string[] | undefined>): ActionResult<never> {
  const cleaned: Record<string, string[]> = {};
  for (const [field, messages] of Object.entries(fieldErrors)) {
    if (messages && messages.length > 0) cleaned[field] = messages;
  }
  return { ok: false, message: "Check the highlighted fields.", fieldErrors: cleaned };
}
