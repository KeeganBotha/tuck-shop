import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { LoadMore } from "@/components/LoadMore";
import { getCorrectionRequests } from "../_data/customers.service";
import { ResolveRequestForm } from "./ResolveRequestForm";

const DATE = new Intl.DateTimeFormat("en-ZA", { dateStyle: "medium", timeZone: "Africa/Johannesburg" });

export async function RequestsSection({ status, limit }: { status: "OPEN" | "CLOSED"; limit: number }) {
  const { requests, total } = await getCorrectionRequests(status, limit);

  if (requests.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
        {status === "OPEN" ? "No open requests. Customers raise them from their history." : "No closed requests yet."}
      </div>
    );
  }

  return (
    <>
      <ul className="flex flex-col gap-3">
        {requests.map((request) => (
          <li key={request.id} className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4 text-card-foreground">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Link href={`/admin/customers/${request.customerAccountId}`} className="font-medium underline underline-offset-4">
                {request.customerName}
              </Link>
              <span className="text-sm text-muted-foreground">{DATE.format(request.createdAt)}</span>
            </div>
            <p className="text-sm break-words whitespace-pre-wrap">{request.message}</p>
            {request.saleId && (
              <Link href={`/admin/sales/${request.saleId}`} className="text-sm font-medium underline underline-offset-4">
                View the sale
              </Link>
            )}
            {request.paymentId && <p className="text-sm text-muted-foreground">About a payment they reported.</p>}
            {request.status === "OPEN" ? (
              <ResolveRequestForm requestId={request.id} />
            ) : (
              <div className="flex flex-col gap-1 text-sm">
                <Badge variant="outline" className="w-fit">
                  {request.status === "RESOLVED" ? "Fixed" : "Not changed"}
                </Badge>
                <p className="break-words text-muted-foreground">{request.resolution}</p>
              </div>
            )}
          </li>
        ))}
      </ul>
      <LoadMore limit={limit} shownCount={requests.length} totalCount={total} />
    </>
  );
}
