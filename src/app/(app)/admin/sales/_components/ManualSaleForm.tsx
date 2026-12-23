"use client";

import { useRouter } from "next/navigation";
import { FormProvider, useFieldArray, useWatch } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { FormActions } from "@/components/FormActions";
import { RHFInput } from "@/components/RHFInput";
import { RHFSelect } from "@/components/RHFSelect";
import { useActionForm } from "@/hooks/use-action-form";
import { formatZAR } from "@/lib/shared/money";
import { recordManualSale } from "../actions";
import { manualSaleSchema } from "../_data/sales.schemas";

type Props = {
  customers: { id: string; displayName: string }[];
  products: { id: string; label: string; priceCents: number; stockQuantity: number }[];
  quoteVersion: string;
};

const WALK_UP = "walk-up";
const PAID_WITH = [
  { value: "ACCOUNT", label: "Their account (credit first, then the tab)" },
  { value: "CASH", label: "Cash, paid now" },
  { value: "EFT", label: "EFT, paid now" },
  { value: "ZAPPER", label: "Zapper, paid now" },
];
const emptyItem = () => ({ productId: "", quantity: "1" });

// A sale the owner records for someone. The total shown is a preview from
// the prices on this page; the server prices the sale itself and refuses it
// if a price has changed since the page loaded.
export function ManualSaleForm({ customers, products, quoteVersion }: Props) {
  const router = useRouter();
  const { form, onSubmit } = useActionForm({
    schema: manualSaleSchema,
    defaultValues: () => ({
      requestId: crypto.randomUUID(),
      quoteVersion,
      customerAccountId: "",
      paidWith: "CASH" as const,
      items: [emptyItem()],
    }),
    action: recordManualSale,
    successMessage: "Sale recorded",
    onSuccess: ({ saleId }) => router.push(`/admin/sales/${saleId}`),
  });
  const { fields, append, remove } = useFieldArray({ control: form.control, name: "items" });
  const items = useWatch({ control: form.control, name: "items" }) ?? [];
  const priceOf = new Map(products.map((product) => [product.id, product.priceCents]));
  const totalCents = items.reduce((sum, item) => sum + (priceOf.get(String(item?.productId)) ?? 0) * (Number(item?.quantity) || 0), 0);
  const listError = form.formState.errors.items?.root?.message ?? form.formState.errors.items?.message;

  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <RHFSelect
            name="customerAccountId"
            label="Customer"
            placeholder="Walk-up buyer, no account"
            options={[{ value: WALK_UP, label: "Walk-up buyer, no account" }, ...customers.map((c) => ({ value: c.id, label: c.displayName }))]}
          />
          <RHFSelect name="paidWith" label="Paid with" options={PAID_WITH} />
        </div>
        {fields.map((field, index) => (
          <div key={field.id} className="grid gap-3 rounded-lg border border-border p-3 sm:grid-cols-[1fr_8rem_auto] sm:items-end">
            <RHFSelect
              name={`items.${index}.productId`}
              label="Product"
              placeholder="Choose a product"
              options={products.map((product) => ({
                value: product.id,
                label: `${product.label}, ${formatZAR(product.priceCents)} (${product.stockQuantity} left)`,
              }))}
            />
            <RHFInput name={`items.${index}.quantity`} label="How many" inputMode="numeric" autoComplete="off" />
            {fields.length > 1 && (
              <Button type="button" variant="outline" className="h-10 px-4" onClick={() => remove(index)}>
                Remove
              </Button>
            )}
          </div>
        ))}
        {listError && (
          <p role="alert" className="text-sm text-destructive">
            {listError}
          </p>
        )}
        <Button type="button" variant="outline" className="h-10 w-fit px-4" onClick={() => append(emptyItem())}>
          Add another item
        </Button>
        <p className="text-base">
          Total: <span className="font-semibold tabular-nums">{formatZAR(totalCents)}</span>
        </p>
        <FormActions label="Record sale" pendingLabel="Recording…" />
      </form>
    </FormProvider>
  );
}
