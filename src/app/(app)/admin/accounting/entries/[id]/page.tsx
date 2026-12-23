import { Suspense } from "react";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Spinner } from "@/components/Spinner";
import { EntryDetailSection } from "../../_components/EntryDetailSection";

export default async function EntryPage({ params }: PageProps<"/admin/accounting/entries/[id]">) {
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();

  return (
    <Suspense key={id.data} fallback={<Spinner />}>
      <EntryDetailSection id={id.data} />
    </Suspense>
  );
}
