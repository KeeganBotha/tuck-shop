import { Suspense } from "react";
import { Spinner } from "@/components/Spinner";
import { PageHeader } from "../../_components/PageHeader";
import { StockCountSection } from "../_components/StockCountSection";

export default function StockCountPage() {
  return (
    <>
      <PageHeader
        back={{ href: "/admin/stock", label: "Stock" }}
        title="Count stock"
        description="Count every product. Saving the count changes nothing; you review the differences and approve them on the next screen."
      />
      <Suspense fallback={<Spinner />}>
        <StockCountSection />
      </Suspense>
    </>
  );
}
