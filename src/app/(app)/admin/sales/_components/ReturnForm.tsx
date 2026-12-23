"use client";

import { FormProvider } from "react-hook-form";
import { FormActions } from "@/components/FormActions";
import { RHFCheckbox } from "@/components/RHFCheckbox";
import { RHFInput } from "@/components/RHFInput";
import { RHFSelect } from "@/components/RHFSelect";
import { useActionForm } from "@/hooks/use-action-form";
import { recordSaleReturn } from "../actions";
import { saleReturnSchema } from "../_data/sales.schemas";

type Props = {
  saleId: string;
  hasAccount: boolean;
  lines: { saleLineId: string; label: string; returnable: number }[];
};

export function ReturnForm({ saleId, hasAccount, lines }: Props) {
  const refundOptions = [
    ...(hasAccount ? [{ value: "ACCOUNT", label: "Back onto their account" }] : []),
    { value: "CASH_BOX", label: "Cash from the cash box" },
    { value: "BANK", label: "EFT from the bank account" },
  ];
  const { form, onSubmit } = useActionForm({
    schema: saleReturnSchema,
    defaultValues: () => ({
      requestId: crypto.randomUUID(),
      saleId,
      refundTo: (hasAccount ? "ACCOUNT" : "CASH_BOX") as "ACCOUNT" | "CASH_BOX" | "BANK",
      reason: "",
      lines: lines.map((line) => ({ saleLineId: line.saleLineId, quantity: "0", restocked: true })),
    }),
    action: recordSaleReturn,
    successMessage: "Return recorded",
  });

  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {lines.map((line, index) => (
          <div key={line.saleLineId} className="grid gap-3 rounded-lg border border-border p-3 sm:grid-cols-[1fr_8rem] sm:items-start">
            <div className="space-y-2">
              <p className="font-medium">{line.label}</p>
              <p className="text-sm text-muted-foreground">Up to {line.returnable} can come back.</p>
              <RHFCheckbox name={`lines.${index}.restocked`} label="Goes back on the shelf to sell again" />
            </div>
            <RHFInput name={`lines.${index}.quantity`} label="How many came back" inputMode="numeric" autoComplete="off" />
          </div>
        ))}
        <div className="grid gap-4 sm:grid-cols-2">
          <RHFSelect name="refundTo" label="Refund" options={refundOptions} />
          <RHFInput name="reason" label="Reason" autoComplete="off" />
        </div>
        <FormActions label="Record return" pendingLabel="Recording…" />
      </form>
    </FormProvider>
  );
}
