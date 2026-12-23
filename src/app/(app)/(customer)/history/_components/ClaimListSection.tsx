import { Badge } from "@/components/ui/badge";
import { formatShortDate } from "@/lib/server/dates";
import { formatZAR } from "@/lib/shared/money";
import { getMyClaimsPage } from "../../_data/account.service";

const STATUS_LABEL = { PENDING: "Waiting for the owner", VERIFIED: "Verified", REJECTED: "Rejected" } as const;
const METHOD_LABEL = { CASH: "Cash", EFT: "EFT", ZAPPER: "Zapper" } as const;

export async function ClaimListSection() {
  const claims = await getMyClaimsPage();

  if (claims.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
        No payments reported yet. When you pay the shop, report it from your account page.
      </p>
    );
  }

  return (
    <ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
      {claims.map((claim) => (
        <li key={claim.id} className="flex flex-col gap-1 px-4 py-3">
          <div className="flex items-center justify-between gap-3">
            <p className="font-medium text-foreground tabular-nums">
              {METHOD_LABEL[claim.method]} {formatZAR(claim.amountCents)}
            </p>
            <Badge variant="outline">{STATUS_LABEL[claim.status]}</Badge>
          </div>
          <p className="text-sm text-muted-foreground">{formatShortDate(claim.date)}</p>
          {claim.decisionReason && (
            <p className="text-sm text-muted-foreground">Reason: {claim.decisionReason}</p>
          )}
        </li>
      ))}
    </ul>
  );
}
