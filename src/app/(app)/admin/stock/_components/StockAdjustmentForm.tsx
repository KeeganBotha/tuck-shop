"use client";

import { FormProvider } from "react-hook-form";
import { FormActions } from "@/components/FormActions";
import { RHFInput } from "@/components/RHFInput";
import { RHFSelect } from "@/components/RHFSelect";
import { useActionForm } from "@/hooks/use-action-form";
import { recordStockAdjustment } from "../actions";
import { stockAdjustmentSchema } from "../_data/stock.schemas";

const KINDS = [
  { value: "LOSS", label: "Lost, damaged or expired (a cost to the shop)" },
  { value: "OWNER_WITHDRAWAL", label: "Taken by the owner (not a shop cost)" },
];

export function StockAdjustmentForm({ products }: { products: { id: string; label: string }[] }) {
  const { form, onSubmit } = useActionForm({
    schema: stockAdjustmentSchema,
    defaultValues: () => ({ requestId: crypto.randomUUID(), kind: "LOSS" as const, productId: "", quantity: "", reason: "" }),
    action: recordStockAdjustment,
    successMessage: "Stock updated",
  });

  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
        <RHFSelect name="kind" label="What happened" options={KINDS} containerClassName="sm:col-span-2" />
        <RHFSelect
          name="productId"
          label="Product"
          placeholder="Choose a product"
          options={products.map((product) => ({ value: product.id, label: product.label }))}
        />
        <RHFInput name="quantity" label="How many units" inputMode="numeric" autoComplete="off" />
        <RHFInput name="reason" label="Reason" autoComplete="off" containerClassName="sm:col-span-2" />
        <div className="sm:col-span-2">
          <FormActions label="Record it" pendingLabel="Recording…" />
        </div>
      </form>
    </FormProvider>
  );
}
