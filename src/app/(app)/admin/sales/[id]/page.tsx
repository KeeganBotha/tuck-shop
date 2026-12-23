import { Suspense } from "react";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Spinner } from "@/components/Spinner";
import { SaleDetailSection } from "../_components/SaleDetailSection";

export default async function SalePage({ params }: PageProps<"/admin/sales/[id]">) {
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();

  return (
    <Suspense fallback={<Spinner />}>
      <SaleDetailSection id={id.data} />
    </Suspense>
  );
}
