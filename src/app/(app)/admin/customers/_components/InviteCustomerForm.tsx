"use client";

import { FormProvider } from "react-hook-form";
import { FormActions } from "@/components/FormActions";
import { RHFInput } from "@/components/RHFInput";
import { useActionForm } from "@/hooks/use-action-form";
import { inviteCustomer } from "../actions";
import { inviteCustomerSchema } from "../_data/customers.schemas";

export function InviteCustomerForm() {
  const { form, onSubmit } = useActionForm({
    schema: inviteCustomerSchema,
    defaultValues: () => ({ email: "", displayName: "" }),
    action: inviteCustomer,
    successMessage: "Customer invited",
  });

  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
        <RHFInput name="displayName" label="Name" autoComplete="off" />
        <RHFInput name="email" label="Google email address" type="email" inputMode="email" autoComplete="off" />
        <div className="sm:col-span-2">
          <FormActions label="Invite customer" pendingLabel="Inviting…" />
        </div>
      </form>
    </FormProvider>
  );
}
