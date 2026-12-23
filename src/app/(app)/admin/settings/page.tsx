import { Suspense } from "react";
import { Spinner } from "@/components/Spinner";
import { FormCard, PageHeader } from "../_components/PageHeader";
import { SettingsSection } from "./_components/SettingsSection";

export default function SettingsPage() {
  return (
    <>
      <PageHeader
        title="Settings"
        description="How customers pay you. They see this when they report a payment. Give only what someone needs to pay: an account number and a reference to use, never a password or PIN."
      />
      <FormCard>
        <Suspense fallback={<Spinner />}>
          <SettingsSection />
        </Suspense>
      </FormCard>
    </>
  );
}
