"use client";

import { FormProvider } from "react-hook-form";
import { FormActions } from "@/components/FormActions";
import { RHFInput } from "@/components/RHFInput";
import { RHFSelect } from "@/components/RHFSelect";
import { useActionForm } from "@/hooks/use-action-form";
import { refundPrepaid } from "../actions";
import { refundPrepaidSchema } from "../_data/payments.schemas";

const PAID_FROM = [
  { value: "CASH_BOX", label: "Cash box" },
  { value: "BANK", label: "Bank account" },
];

// Hand a customer's unused credit back to them (SPEC posting matrix: refund).
export function RefundPrepaidForm({ customerAccountId }: { customerAccountId: string }) {
  const { form, onSubmit } = useActionForm({
    schema: refundPrepaidSchema,
    defaultValues: () => ({
      requestId: crypto.randomUUID(),
      customerAccountId,
      amount: "",
      paidFrom: "CASH_BOX" as const,
      reason: "",
    }),
    action: refundPrepaid,
    successMessage: "Credit paid out",
  });

  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
        <RHFInput name="amount" label="Amount in rand" inputMode="decimal" autoComplete="off" />
        <RHFSelect name="paidFrom" label="Paid out of" options={PAID_FROM} />
        <RHFInput name="reason" label="Reason" autoComplete="off" containerClassName="sm:col-span-2" />
        <div className="sm:col-span-2">
          <FormActions label="Pay out credit" pendingLabel="Paying out…" />
        </div>
      </form>
    </FormProvider>
  );
}
