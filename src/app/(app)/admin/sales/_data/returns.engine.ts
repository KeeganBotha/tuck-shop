import "server-only";
import { insertAuditEvent } from "@/app/(app)/admin/_data/audit.provider";
import { DomainError } from "@/lib/server/domain-error";
import { isIdempotencyKey, requestHash } from "@/lib/server/request-hash";
import { withSerializableTx, withUniqueRetry } from "@/lib/server/tx";
import { ISO_DATE_PATTERN } from "@/lib/shared/dates";
import { isCents } from "@/lib/shared/money";
import { findPostedEntry, postEntry } from "@/app/(app)/admin/accounting/_data/ledger.engine";
import type { PostedEntry } from "@/app/(app)/admin/accounting/_data/ledger.types";
import { returnLines } from "@/app/(app)/admin/accounting/_data/postings";
import { normaliseCustomer } from "@/app/(app)/admin/accounting/_data/subledger.engine";
import { touchCustomer } from "@/app/(app)/admin/accounting/_data/subledger.provider";
import { returnCost } from "@/app/(app)/admin/stock/_data/costing";
import { restockReturn } from "@/app/(app)/admin/stock/_data/inventory.engine";
import { findReturnByKey, findSaleById, insertReturn, lockSale, sumReturnedBySaleLine } from "./sales.provider";
import type { RecordReturnInput, ReturnDto } from "./sales.types";

// Returns (SPEC "Integrity & corrections", A15): a credit document with
// lines, cumulative quantity per sale line bounded under the sale's row lock,
// goods valued at the ORIGINAL issue cost, restocked or posted as a loss, and
// the refund credited to the customer's account (then normalised) or paid out.

export type ReturnResult = { ret: ReturnDto; entry: PostedEntry; offset: PostedEntry | null; replayed: boolean };

export async function recordReturn(input: RecordReturnInput): Promise<ReturnResult> {
  if (!isIdempotencyKey(input.idempotencyKey)) throw new DomainError("VALIDATION", "Missing request id; reload and try again.");
  if (!ISO_DATE_PATTERN.test(input.effectiveDate)) throw new DomainError("VALIDATION", "Invalid date.");
  if (!input.reason.trim()) throw new DomainError("REASON_REQUIRED", "Say why the goods came back.");
  if (input.lines.length === 0) throw new DomainError("VALIDATION", "Choose at least one line to return.");
  const seen = new Set<string>();
  for (const line of input.lines) {
    if (!isCents(line.quantity) || line.quantity < 1) throw new DomainError("VALIDATION", "Return quantities must be whole numbers above zero.");
    if (seen.has(line.saleLineId)) throw new DomainError("VALIDATION", "A sale line appears twice.");
    seen.add(line.saleLineId);
  }
  const lines = [...input.lines].sort((a, b) => a.saleLineId.localeCompare(b.saleLineId));
  const hash = requestHash({ saleId: input.saleId, lines, reason: input.reason, refundTo: input.refundTo, effectiveDate: input.effectiveDate });

  return withUniqueRetry(() => withSerializableTx(async (tx) => {
    const existing = await findReturnByKey(tx, input.idempotencyKey);
    if (existing) {
      if (existing.actorId !== input.actorId || requestHash({ saleId: existing.saleId, lines: existing.lines.map((line) => ({ saleLineId: line.saleLineId, quantity: line.quantity, restocked: line.restocked })).sort((a, b) => a.saleLineId.localeCompare(b.saleLineId)), reason: existing.reason, refundTo: existing.refundTo, effectiveDate: input.effectiveDate }) !== hash) {
        throw new DomainError("IDEMPOTENCY_CONFLICT", "This request id was already used for a different return.");
      }
      const entry = await findPostedEntry(tx, `sale_return:${existing.id}`);
      return { ret: existing, entry, offset: null, replayed: true };
    }

    if (!(await lockSale(tx, input.saleId))) throw new DomainError("NOT_FOUND", "That sale does not exist.");
    const sale = (await findSaleById(tx, input.saleId))!;
    if (input.refundTo === "ACCOUNT" && !sale.customerAccountId) {
      throw new DomainError("VALIDATION", "A walk-up sale has no account to credit; refund cash or bank.");
    }
    const already = await sumReturnedBySaleLine(tx, sale.id);
    const saleLineById = new Map(sale.lines.map((line) => [line.id, line]));

    const valued = lines.map((line) => {
      const sold = saleLineById.get(line.saleLineId);
      if (!sold) throw new DomainError("VALIDATION", "That line is not part of this sale.");
      const prior = already.get(line.saleLineId) ?? { quantity: 0, costCents: 0, amountCents: 0 };
      const remaining = sold.quantity - prior.quantity;
      if (line.quantity > remaining) {
        throw new DomainError(
          "VALIDATION",
          remaining === 0
            ? `${sold.nameSnapshot} has already been fully returned.`
            : `Only ${remaining} of ${sold.nameSnapshot} can still be returned.`,
        );
      }
      return {
        ...line,
        productId: sold.productId,
        amountCents: line.quantity * sold.unitPriceCents,
        costCents: returnCost(sold, prior, line.quantity),
      };
    });

    const ret = await insertReturn(tx, {
      saleId: sale.id,
      reason: input.reason.trim(),
      refundTo: input.refundTo,
      actorId: input.actorId,
      idempotencyKey: input.idempotencyKey,
      lines: valued.map((line) => ({ saleLineId: line.saleLineId, quantity: line.quantity, amountCents: line.amountCents, costCents: line.costCents, restocked: line.restocked })),
    });

    for (const line of valued) {
      if (line.restocked) {
        await restockReturn(tx, {
          productId: line.productId,
          quantity: line.quantity,
          costCents: line.costCents,
          sourceType: "sale_return",
          sourceId: ret.id,
          actorId: input.actorId,
          effectiveDate: input.effectiveDate,
        });
      }
    }

    const entry = await postEntry(tx, returnEntryInput(ret, sale.customerAccountId, input.effectiveDate));
    let offset: PostedEntry | null = null;
    if (input.refundTo === "ACCOUNT" && sale.customerAccountId) {
      await touchCustomer(tx, sale.customerAccountId);
      offset = await normaliseCustomer(tx, {
        customerAccountId: sale.customerAccountId,
        actorId: input.actorId,
        effectiveDate: input.effectiveDate,
        triggerEntryId: entry.id,
      });
    }
    await insertAuditEvent(tx, {
      actorId: input.actorId,
      entity: "sale_return",
      entityId: ret.id,
      action: "SALE_RETURNED",
      metadata: { saleId: sale.id, amountCents: ret.amountCents, refundTo: ret.refundTo, entryId: entry.id },
    });
    return { ret, entry, offset, replayed: false };
  }), "idempotencyKey");
}

function returnEntryInput(ret: ReturnDto, customerAccountId: string | null, effectiveDate: string) {
  const restockedCostCents = ret.lines.filter((line) => line.restocked).reduce((sum, line) => sum + line.costCents, 0);
  const lossCostCents = ret.lines.filter((line) => !line.restocked).reduce((sum, line) => sum + line.costCents, 0);
  return {
    eventType: "RETURN" as const,
    sourceType: "sale_return",
    sourceId: ret.id,
    idempotencyKey: `sale_return:${ret.id}`,
    effectiveDate,
    actorId: ret.actorId,
    description: `Return on sale: ${ret.reason}`,
    reason: ret.reason,
    lines: returnLines({ customerAccountId, amountCents: ret.amountCents, restockedCostCents, lossCostCents, refundTo: ret.refundTo }),
  };
}
