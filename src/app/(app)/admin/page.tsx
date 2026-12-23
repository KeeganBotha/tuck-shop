import { Suspense } from "react";
import { Spinner } from "@/components/Spinner";
import { OverviewCountsSection } from "./_components/OverviewCountsSection";

export default function AdminOverviewPage() {
  return (
    <>
      <h1 className="text-xl font-semibold tracking-tight text-foreground">Overview</h1>
      <Suspense fallback={<Spinner />}>
        <OverviewCountsSection />
      </Suspense>
    </>
  );
}
