import { Suspense } from "react";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Spinner } from "@/components/Spinner";
import { CountDetailSection } from "../../_components/CountDetailSection";

export default async function StockCountDetailPage({ params }: PageProps<"/admin/stock/count/[id]">) {
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();

  return (
    <Suspense fallback={<Spinner />}>
      <CountDetailSection id={id.data} />
    </Suspense>
  );
}
