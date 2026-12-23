import { Suspense } from "react";
import Link from "next/link";
import { Spinner } from "@/components/Spinner";
import { limitParamSchema } from "@/lib/pagination";
import { PageHeader } from "../../_components/PageHeader";
import { RequestsSection } from "../_components/RequestsSection";

export default async function CorrectionRequestsPage({ searchParams }: PageProps<"/admin/customers/requests">) {
  const query = await searchParams;
  const limit = limitParamSchema.parse(query.limit);
  const status = query.show === "closed" ? "CLOSED" : "OPEN";

  return (
    <>
      <PageHeader
        back={{ href: "/admin/customers", label: "Customers" }}
        title="Correction requests"
        description="Closing a request moves no money. Make the fix first (a return on the sale, a payment, or a reversal), then say here what you did."
      />
      <p className="text-sm">
        {status === "OPEN" ? (
          <Link href="/admin/customers/requests?show=closed" className="font-medium underline underline-offset-4">
            Show closed requests
          </Link>
        ) : (
          <Link href="/admin/customers/requests" className="font-medium underline underline-offset-4">
            Show open requests
          </Link>
        )}
      </p>
      <Suspense key={`${status}-${limit}`} fallback={<Spinner />}>
        <RequestsSection status={status} limit={limit} />
      </Suspense>
    </>
  );
}
