import { Suspense } from "react";
import { Spinner } from "@/components/Spinner";
import { FormCard, PageHeader, Section } from "../_components/PageHeader";
import { NewSupplierForm } from "./_components/SupplierForm";
import { SupplierListSection } from "./_components/SupplierListSection";

export default function SuppliersPage() {
  return (
    <>
      <PageHeader title="Suppliers" description="Where you buy stock. A supplier is never deleted, because past receipts point at it." />
      <Section title="Add a supplier">
        <FormCard>
          <NewSupplierForm />
        </FormCard>
      </Section>
      <Section title="All suppliers">
        <Suspense fallback={<Spinner />}>
          <SupplierListSection />
        </Suspense>
      </Section>
    </>
  );
}
