"use client";

import { FormProvider } from "react-hook-form";
import { FormActions } from "@/components/FormActions";
import { RHFInput } from "@/components/RHFInput";
import { RHFSelect } from "@/components/RHFSelect";
import { useActionForm } from "@/hooks/use-action-form";
import { METHOD_LABEL, options } from "../../_components/labels";
import { recordPayment } from "../actions";
import { recordPaymentSchema } from "../_data/payments.schemas";

type Props = {
  /** Fixed when the form sits on one customer's page. */
  customerAccountId?: string;
  customers?: { id: string; displayName: string }[];
};

// Money the owner has already seen arrive: recorded and verified in one step.
export function RecordPaymentForm({ customerAccountId, customers = [] }: Props) {
  const { form, onSubmit } = useActionForm({
    schema: recordPaymentSchema,
    defaultValues: () => ({
      requestId: crypto.randomUUID(),
      customerAccountId: customerAccountId ?? "",
      method: "CASH" as const,
      amount: "",
      externalRef: "",
      note: "",
    }),
    action: recordPayment,
    successMessage: "Payment recorded",
  });

  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
        {!customerAccountId && (
          <RHFSelect
            name="customerAccountId"
            label="Customer"
            placeholder="Choose a customer"
            options={customers.map((customer) => ({ value: customer.id, label: customer.displayName }))}
            containerClassName="sm:col-span-2"
          />
        )}
        <RHFSelect name="method" label="How they paid" options={options(METHOD_LABEL)} />
        <RHFInput name="amount" label="Amount in rand" inputMode="decimal" autoComplete="off" />
        <RHFInput name="externalRef" label="Reference on the statement (optional)" autoComplete="off" />
        <RHFInput name="note" label="Note (optional)" autoComplete="off" />
        <div className="sm:col-span-2">
          <FormActions label="Record payment" pendingLabel="Recording…" />
        </div>
      </form>
    </FormProvider>
  );
}
