import { Suspense } from "react";
import { Spinner } from "@/components/Spinner";
import { limitParamSchema } from "@/lib/pagination";
import { FormCard, PageHeader, Section } from "../_components/PageHeader";
import { CustomerListSection } from "./_components/CustomerListSection";
import { InviteCustomerForm } from "./_components/InviteCustomerForm";

export default async function CustomersPage({ searchParams }: PageProps<"/admin/customers">) {
  const limit = limitParamSchema.parse((await searchParams).limit);

  return (
    <>
      <PageHeader
        title="Customers"
        description="Only people listed here can sign in. New customers start prepaid only, until you give them a tab limit."
        actions={[{ href: "/admin/customers/requests", label: "Correction requests" }]}
      />
      <Section title="Invite a customer">
        <FormCard>
          <InviteCustomerForm />
        </FormCard>
      </Section>
      <Section title="All customers">
        <Suspense key={limit} fallback={<Spinner />}>
          <CustomerListSection limit={limit} />
        </Suspense>
      </Section>
    </>
  );
}
