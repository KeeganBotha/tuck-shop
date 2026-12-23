import { Suspense } from "react";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Spinner } from "@/components/Spinner";
import { CustomerDetailSection } from "../_components/CustomerDetailSection";

export default async function CustomerPage({ params }: PageProps<"/admin/customers/[id]">) {
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();

  return (
    <Suspense fallback={<Spinner />}>
      <CustomerDetailSection id={id.data} />
    </Suspense>
  );
}
