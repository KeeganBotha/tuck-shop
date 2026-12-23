import { Suspense } from "react";
import { Spinner } from "@/components/Spinner";
import { ClaimListSection } from "./_components/ClaimListSection";

export default function HistoryPage() {
  return (
    <>
      <h1 className="text-xl font-semibold tracking-tight text-foreground">History</h1>
      <h2 className="text-sm font-medium text-muted-foreground">Payments you reported</h2>
      <Suspense fallback={<Spinner />}>
        <ClaimListSection />
      </Suspense>
    </>
  );
}
