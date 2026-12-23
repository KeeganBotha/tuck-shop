import { Suspense } from "react";
import { Spinner } from "@/components/Spinner";
import { limitParamSchema } from "@/lib/pagination";
import { FormCard, PageHeader, Section } from "../_components/PageHeader";
import { CashEventFormSection } from "./_components/CashEventFormSection";
import { CashEventListSection } from "./_components/CashEventListSection";

export default async function MoneyPage({ searchParams }: PageProps<"/admin/money">) {
  const limit = limitParamSchema.parse((await searchParams).limit);

  return (
    <>
      <PageHeader
        title="Money"
        description="Money that moves without a sale: what you put in or take out, expenses, paying suppliers, Zapper payouts and transfers."
      />
      <Section title="Record a money event">
        <FormCard>
          <Suspense fallback={<Spinner />}>
            <CashEventFormSection />
          </Suspense>
        </FormCard>
      </Section>
      <Section title="Recent money events">
        <Suspense key={limit} fallback={<Spinner />}>
          <CashEventListSection limit={limit} />
        </Suspense>
      </Section>
    </>
  );
}
