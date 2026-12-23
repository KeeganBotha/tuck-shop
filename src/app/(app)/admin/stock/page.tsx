import { Suspense } from "react";
import { Spinner } from "@/components/Spinner";
import { limitParamSchema } from "@/lib/pagination";
import { PageHeader, Section } from "../_components/PageHeader";
import { ProductListSection } from "./_components/ProductListSection";
import { ReceiptListSection } from "./_components/ReceiptListSection";

export default async function StockPage({ searchParams }: PageProps<"/admin/stock">) {
  const limit = limitParamSchema.parse((await searchParams).limit);

  return (
    <>
      <PageHeader
        title="Stock"
        description="Stock only changes through a receipt, a sale, a return, a count, or a loss you record. Nothing is edited by hand."
        actions={[
          { href: "/admin/stock/receive", label: "Receive stock", primary: true },
          { href: "/admin/stock/products/new", label: "Add product" },
          { href: "/admin/stock/count", label: "Count stock" },
          { href: "/admin/stock/adjust", label: "Record a loss" },
        ]}
      />
      <Section title="Products">
        <Suspense fallback={<Spinner />}>
          <ProductListSection />
        </Suspense>
      </Section>
      <Section title="Receipts">
        <Suspense key={limit} fallback={<Spinner />}>
          <ReceiptListSection limit={limit} />
        </Suspense>
      </Section>
    </>
  );
}
