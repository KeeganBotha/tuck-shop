import { Suspense } from "react";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Spinner } from "@/components/Spinner";
import { ProductDetailSection } from "../../_components/ProductDetailSection";

export default async function ProductPage({ params }: PageProps<"/admin/stock/products/[id]">) {
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();

  return (
    <Suspense fallback={<Spinner />}>
      <ProductDetailSection id={id.data} />
    </Suspense>
  );
}
