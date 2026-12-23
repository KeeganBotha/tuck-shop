import { Suspense } from "react";
import { Spinner } from "@/components/Spinner";
import { limitParamSchema } from "@/lib/pagination";
import { PageHeader } from "../_components/PageHeader";
import { SaleListSection } from "./_components/SaleListSection";

export default async function SalesPage({ searchParams }: PageProps<"/admin/sales">) {
  const limit = limitParamSchema.parse((await searchParams).limit);

  return (
    <>
      <PageHeader
        title="Sales"
        description="A sale is never edited or deleted. To correct one, open it and record a return."
        actions={[{ href: "/admin/sales/new", label: "Record a sale", primary: true }]}
      />
      <Suspense key={limit} fallback={<Spinner />}>
        <SaleListSection limit={limit} />
      </Suspense>
    </>
  );
}
