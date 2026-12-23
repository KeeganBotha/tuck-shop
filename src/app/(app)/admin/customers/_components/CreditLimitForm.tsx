"use client";

import { FormProvider } from "react-hook-form";
import { FormActions } from "@/components/FormActions";
import { RHFInput } from "@/components/RHFInput";
import { useActionForm } from "@/hooks/use-action-form";
import { setCreditLimit } from "../actions";
import { setCreditLimitSchema } from "../_data/customers.schemas";

export function CreditLimitForm({ customerAccountId, currentRand }: { customerAccountId: string; currentRand: string }) {
  const { form, onSubmit } = useActionForm({
    schema: setCreditLimitSchema,
    defaultValues: () => ({ customerAccountId, creditLimit: currentRand }),
    action: setCreditLimit,
    successMessage: "Tab limit changed",
  });

  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <RHFInput name="creditLimit" label="Tab limit in rand (0 = prepaid only)" inputMode="decimal" autoComplete="off" />
        <FormActions label="Change tab limit" pendingLabel="Changing…" />
      </form>
    </FormProvider>
  );
}
