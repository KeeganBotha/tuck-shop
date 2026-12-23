import Link from "next/link";
import { LoadMore } from "@/components/LoadMore";
import { MoneyText } from "@/components/MoneyText";
import { formatShortDate } from "@/lib/server/dates";
import { METHOD_LABEL } from "../../_components/labels";
import { listPendingClaims } from "../_data/payments.service";
import { ClaimDecision } from "./ClaimDecision";

export async function PendingClaimsSection({ limit }: { limit: number }) {
  const { claims, total } = await listPendingClaims(limit);

  if (claims.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
        Nothing waiting. A claim shows here when a customer reports a payment.
      </div>
    );
  }

  return (
    <>
      <ul className="flex flex-col gap-3">
        {claims.map((claim) => (
          <li key={claim.id} className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4 text-card-foreground">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <Link href={`/admin/customers/${claim.customerAccountId}`} className="font-medium underline underline-offset-4">
                {claim.customerName}
              </Link>
              <MoneyText cents={claim.amountCents} className="text-lg font-semibold" />
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-muted-foreground">Method</dt>
                <dd>{METHOD_LABEL[claim.method]}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Paid on</dt>
                <dd>{formatShortDate(claim.claimedOn)}</dd>
              </div>
              <div className="col-span-2 sm:col-span-1">
                <dt className="text-muted-foreground">Their reference</dt>
                <dd className="break-all">{claim.reference ?? "None given"}</dd>
              </div>
            </dl>
            {claim.note && <p className="text-sm break-words text-muted-foreground">{claim.note}</p>}
            {claim.lookAlikes > 0 && (
              <p role="status" className="rounded-md border border-border bg-muted px-3 py-2 text-sm">
                Possible duplicate: {claim.lookAlikes === 1 ? "1 other claim" : `${claim.lookAlikes} other claims`} from this
                customer with the same method, amount and date. Make sure the money arrived once for each before approving.
              </p>
            )}
            <ClaimDecision paymentId={claim.id} />
          </li>
        ))}
      </ul>
      <LoadMore limit={limit} shownCount={claims.length} totalCount={total} />
    </>
  );
}
