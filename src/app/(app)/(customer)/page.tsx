import { Suspense } from "react";
import { Spinner } from "@/components/Spinner";
import { BalanceChip } from "./_components/BalanceChip";
import { ProductListSection } from "./_components/ProductListSection";

export default function ShopPage() {
  return (
    <>
      <h1 className="sr-only">Shop</h1>
      <Suspense fallback={<Spinner />}>
        <BalanceChip />
      </Suspense>
      <Suspense fallback={<Spinner />}>
        <ProductListSection />
      </Suspense>
    </>
  );
}
