import { Suspense } from "react";
import { Spinner } from "@/components/Spinner";
import { limitParamSchema } from "@/lib/pagination";
import { PageHeader } from "../_components/PageHeader";
import { JournalSection } from "./_components/JournalSection";

export default async function JournalPage({ searchParams }: PageProps<"/admin/accounting">) {
  const limit = limitParamSchema.parse((await searchParams).limit);

  return (
    <>
      <PageHeader
        title="Journal"
        description="Every event in the shop, as it was posted to the books. Entries are never edited or deleted; a mistake is corrected by a new entry."
      />
      <Suspense key={limit} fallback={<Spinner />}>
        <JournalSection limit={limit} />
      </Suspense>
    </>
  );
}
