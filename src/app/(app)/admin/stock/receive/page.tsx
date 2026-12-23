import { Suspense } from "react";
import { Spinner } from "@/components/Spinner";
import { PageHeader } from "../../_components/PageHeader";
import { ReceiveStockSection } from "../_components/ReceiveStockSection";

export default function ReceiveStockPage() {
  return (
    <>
      <PageHeader
        back={{ href: "/admin/stock", label: "Stock" }}
        title="Receive stock"
        description="Enter the invoice as you were charged: packs, units in a pack, and the cost of each line."
      />
      <Suspense fallback={<Spinner />}>
        <ReceiveStockSection />
      </Suspense>
    </>
  );
}
