import { Suspense } from "react";
import { Spinner } from "@/components/Spinner";
import { FormCard, PageHeader } from "../../_components/PageHeader";
import { ManualSaleSection } from "../_components/ManualSaleSection";

export default function NewSalePage() {
  return (
    <>
      <PageHeader
        back={{ href: "/admin/sales", label: "Sales" }}
        title="Record a sale"
        description="For someone who bought without using the app. Prices come from the product list and cannot be changed here."
      />
      <FormCard>
        <Suspense fallback={<Spinner />}>
          <ManualSaleSection />
        </Suspense>
      </FormCard>
    </>
  );
}
