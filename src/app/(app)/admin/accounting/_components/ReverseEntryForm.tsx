"use client";

import { useRouter } from "next/navigation";
import { FormProvider } from "react-hook-form";
import { FormActions } from "@/components/FormActions";
import { RHFInput } from "@/components/RHFInput";
import { useActionForm } from "@/hooks/use-action-form";
import { reverseJournalEntry } from "../actions";
import { reverseEntrySchema } from "../_data/accounting.schemas";

export function ReverseEntryForm({ entryId }: { entryId: string }) {
  const router = useRouter();
  const { form, onSubmit } = useActionForm({
    schema: reverseEntrySchema,
    defaultValues: () => ({ entryId, reason: "" }),
    action: reverseJournalEntry,
    successMessage: "Entry reversed",
    onSuccess: ({ reversalId }) => router.push(`/admin/accounting/entries/${reversalId}`),
  });

  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <RHFInput name="reason" label="Why this entry is wrong" autoComplete="off" />
        <FormActions label="Reverse entry" pendingLabel="Reversing…" variant="destructive" />
      </form>
    </FormProvider>
  );
}
