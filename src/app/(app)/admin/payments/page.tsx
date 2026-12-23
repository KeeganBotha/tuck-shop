import { Suspense } from "react";
import { Spinner } from "@/components/Spinner";
import { limitParamSchema } from "@/lib/pagination";
import { FormCard, PageHeader, Section } from "../_components/PageHeader";
import { DirectPaymentSection } from "./_components/DirectPaymentSection";
import { PendingClaimsSection } from "./_components/PendingClaimsSection";

const CHECKLIST = [
  "Find the money in your bank statement, the Zapper app or the cash box. A message from the customer is not proof.",
  "Check the amount and the date match what you see.",
  "Type the reference from your statement. The same reference cannot be approved twice.",
];

export default async function PaymentsPage({ searchParams }: PageProps<"/admin/payments">) {
  const limit = limitParamSchema.parse((await searchParams).limit);

  return (
    <>
      <PageHeader
        title="Payments"
        description="A customer's balance changes only when you approve a payment here. Reported payments wait until you have seen the money."
      />
      <Section title="Before you approve">
        <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
          {CHECKLIST.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      </Section>
      <Section title="Waiting for you">
        <Suspense key={limit} fallback={<Spinner />}>
          <PendingClaimsSection limit={limit} />
        </Suspense>
      </Section>
      <Section title="Record a payment you received">
        <FormCard>
          <Suspense fallback={<Spinner />}>
            <DirectPaymentSection />
          </Suspense>
        </FormCard>
      </Section>
    </>
  );
}
