import { Suspense } from "react";
import { Spinner } from "@/components/Spinner";
import { FormCard, PageHeader } from "../../_components/PageHeader";
import { StockAdjustmentSection } from "../_components/StockAdjustmentSection";

export default function StockAdjustPage() {
  return (
    <>
      <PageHeader
        back={{ href: "/admin/stock", label: "Stock" }}
        title="Record a loss"
        description="For stock that left without being sold. It comes off at what it cost you, never at the selling price."
      />
      <FormCard>
        <Suspense fallback={<Spinner />}>
          <StockAdjustmentSection />
        </Suspense>
      </FormCard>
    </>
  );
}
