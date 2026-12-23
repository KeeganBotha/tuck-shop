"use client";

import { useRouter } from "next/navigation";
import { FormProvider, useWatch } from "react-hook-form";
import { FormActions } from "@/components/FormActions";
import { RHFInput } from "@/components/RHFInput";
import { useActionForm } from "@/hooks/use-action-form";
import { saveStockCount } from "../actions";
import { stockCountSchema } from "../_data/stock.schemas";

type Props = { products: { id: string; label: string; expected: number }[] };

// Count what is physically there. A difference needs a reason before the
// count can be saved, and nothing changes until the count is approved.
export function StockCountForm({ products }: Props) {
  const router = useRouter();
  const { form, onSubmit } = useActionForm({
    schema: stockCountSchema,
    defaultValues: () => ({ lines: products.map((product) => ({ productId: product.id, counted: "", reason: "" })) }),
    action: saveStockCount,
    onSuccess: ({ countId }) => router.push(`/admin/stock/count/${countId}`),
  });
  const lines = useWatch({ control: form.control, name: "lines" }) ?? [];

  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
        {products.map((product, index) => {
          const typed = String(lines[index]?.counted ?? "").trim();
          const differs = /^\d+$/.test(typed) && Number(typed) !== product.expected;
          return (
            <div key={product.id} className="grid gap-3 rounded-lg border border-border p-3 sm:grid-cols-3">
              <div>
                <p className="font-medium">{product.label}</p>
                <p className="text-sm text-muted-foreground">The books say {product.expected}</p>
              </div>
              <RHFInput name={`lines.${index}.counted`} label="You counted" inputMode="numeric" autoComplete="off" />
              {differs && <RHFInput name={`lines.${index}.reason`} label="Why it differs" autoComplete="off" />}
            </div>
          );
        })}
        <FormActions label="Save count for review" pendingLabel="Saving…" />
      </form>
    </FormProvider>
  );
}
