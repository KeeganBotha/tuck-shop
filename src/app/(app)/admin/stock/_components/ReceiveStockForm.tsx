"use client";

import { useRouter } from "next/navigation";
import { FormProvider, useFieldArray, useWatch } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { FormActions } from "@/components/FormActions";
import { RHFInput } from "@/components/RHFInput";
import { RHFSelect } from "@/components/RHFSelect";
import { useActionForm } from "@/hooks/use-action-form";
import { formatZAR, parseRandToCents } from "@/lib/shared/money";
import { SOURCE_LABEL, options } from "../../_components/labels";
import { receiveStock } from "../actions";
import type { LastCost } from "../_data/products.types";
import { receiveStockSchema } from "../_data/stock.schemas";

type Props = {
  products: { id: string; label: string }[];
  suppliers: { id: string; name: string }[];
  lastCosts: LastCost[];
  today: string;
};

const FUNDS = options(SOURCE_LABEL, ["CASH_BOX", "BANK", "PAYABLE", "OWNER_PERSONAL"]);
const emptyLine = () => ({ productId: "", packs: "", unitsPerPack: "", lineCost: "" });

// The receipt wizard on one page (SPEC rule 7): supplier and invoice, the
// lines in packs, the extra cost of getting it here, and how it was paid.
// Every figure it shows is a preview; the server works out the real ones.
export function ReceiveStockForm({ products, suppliers, lastCosts, today }: Props) {
  const router = useRouter();
  const { form, onSubmit } = useActionForm({
    schema: receiveStockSchema,
    defaultValues: () => ({
      requestId: crypto.randomUUID(),
      supplierId: "",
      invoiceRef: "",
      receivedOn: today,
      fundsSource: "CASH_BOX" as const,
      directCost: "",
      lines: [emptyLine()],
    }),
    action: receiveStock,
    successMessage: "Stock received",
    onSuccess: () => router.push("/admin/stock"),
  });
  const { fields, append, remove } = useFieldArray({ control: form.control, name: "lines" });
  const lines = useWatch({ control: form.control, name: "lines" }) ?? [];
  const directCost = useWatch({ control: form.control, name: "directCost" });

  const lineCents = lines.map((line) => parseRandToCents(String(line?.lineCost ?? "")) ?? 0);
  const invoiceCents = lineCents.reduce((sum, cents) => sum + cents, 0);
  const directCents = parseRandToCents(String(directCost ?? "")) ?? 0;
  const lastCostOf = new Map(lastCosts.map((cost) => [cost.productId, cost]));
  const listError = form.formState.errors.lines?.root?.message ?? form.formState.errors.lines?.message;

  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
        <fieldset className="grid gap-4 sm:grid-cols-3">
          <legend className="mb-3 text-base font-semibold">1. The invoice</legend>
          <RHFSelect
            name="supplierId"
            label="Supplier"
            placeholder="Choose a supplier"
            options={suppliers.map((supplier) => ({ value: supplier.id, label: supplier.name }))}
          />
          <RHFInput name="invoiceRef" label="Invoice or till slip number" autoComplete="off" />
          <RHFInput name="receivedOn" label="Date received" type="date" max={today} />
        </fieldset>

        <fieldset className="flex flex-col gap-3">
          <legend className="mb-3 text-base font-semibold">2. What arrived</legend>
          {fields.map((field, index) => {
            const line = lines[index];
            const units = (Number(line?.packs) || 0) * (Number(line?.unitsPerPack) || 0);
            const last = line?.productId ? lastCostOf.get(String(line.productId)) : undefined;
            return (
              <div key={field.id} className="flex flex-col gap-3 rounded-lg border border-border p-3">
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <RHFSelect
                    name={`lines.${index}.productId`}
                    label="Product"
                    placeholder="Choose a product"
                    options={products.map((product) => ({ value: product.id, label: product.label }))}
                    containerClassName="sm:col-span-2 lg:col-span-1"
                  />
                  <RHFInput name={`lines.${index}.packs`} label="Packs" inputMode="numeric" autoComplete="off" />
                  <RHFInput name={`lines.${index}.unitsPerPack`} label="Units in a pack" inputMode="numeric" autoComplete="off" />
                  <RHFInput name={`lines.${index}.lineCost`} label="Cost of this line in rand" inputMode="decimal" autoComplete="off" />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
                  <p>
                    {units > 0 ? (
                      <>
                        {units} units
                        {lineCents[index] > 0 && <>, about {formatZAR(Math.round(lineCents[index] / units))} each before extra costs</>}
                      </>
                    ) : (
                      "Enter packs and units in a pack."
                    )}
                    {last && (
                      <>
                        {" "}
                        Last time: {formatZAR(last.unitCostCents)} each from {last.supplierName}, {last.unitsPerPack} in a pack.
                      </>
                    )}
                  </p>
                  {fields.length > 1 && (
                    <Button type="button" variant="outline" size="sm" onClick={() => remove(index)}>
                      Remove line
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
          {listError && (
            <p role="alert" className="text-sm text-destructive">
              {listError}
            </p>
          )}
          <Button type="button" variant="outline" className="h-10 w-fit px-4" onClick={() => append(emptyLine())}>
            Add another product
          </Button>
        </fieldset>

        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-3 text-base font-semibold">3. Getting it here, and paying</legend>
          <RHFInput
            name="directCost"
            label="Transport and other direct costs in rand (optional)"
            inputMode="decimal"
            autoComplete="off"
          />
          <RHFSelect name="fundsSource" label="Paid with" options={FUNDS} />
          <p className="text-sm text-muted-foreground sm:col-span-2">
            Extra costs are shared across the lines by value and become part of what each unit cost.
          </p>
        </fieldset>

        <dl className="grid grid-cols-3 gap-3 rounded-lg border border-border bg-muted px-4 py-3 text-sm">
          <div>
            <dt className="text-muted-foreground">Invoice</dt>
            <dd className="font-medium tabular-nums">{formatZAR(invoiceCents)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Extra costs</dt>
            <dd className="font-medium tabular-nums">{formatZAR(directCents)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Total</dt>
            <dd className="font-semibold tabular-nums">{formatZAR(invoiceCents + directCents)}</dd>
          </div>
        </dl>

        <FormActions label="Receive stock" pendingLabel="Receiving…" />
      </form>
    </FormProvider>
  );
}
