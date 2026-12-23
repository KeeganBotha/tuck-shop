"use client";

import { FormProvider } from "react-hook-form";
import { FormActions } from "@/components/FormActions";
import { RHFSelect } from "@/components/RHFSelect";
import { RHFTextarea } from "@/components/RHFTextarea";
import { useActionForm } from "@/hooks/use-action-form";
import { resolveCorrectionRequest } from "../actions";
import { resolveRequestSchema } from "../_data/customers.schemas";

const OUTCOMES = [
  { value: "RESOLVED", label: "Fixed" },
  { value: "DECLINED", label: "Not changing anything" },
];

export function ResolveRequestForm({ requestId }: { requestId: string }) {
  const { form, onSubmit } = useActionForm({
    schema: resolveRequestSchema,
    defaultValues: () => ({ requestId, outcome: "RESOLVED" as const, resolution: "" }),
    action: resolveCorrectionRequest,
    successMessage: "Request closed",
  });

  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <RHFSelect name="outcome" label="Outcome" options={OUTCOMES} />
        <RHFTextarea name="resolution" label="What you did, in words the customer will read" rows={2} />
        <FormActions label="Close request" pendingLabel="Closing…" />
      </form>
    </FormProvider>
  );
}
