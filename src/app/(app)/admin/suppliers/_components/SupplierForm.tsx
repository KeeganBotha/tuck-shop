"use client";

import { FormProvider } from "react-hook-form";
import { FormActions } from "@/components/FormActions";
import { RHFInput } from "@/components/RHFInput";
import { useActionForm } from "@/hooks/use-action-form";
import { createSupplier, updateSupplier } from "../actions";
import { createSupplierSchema, updateSupplierSchema } from "../_data/suppliers.schemas";

export function NewSupplierForm() {
  const { form, onSubmit } = useActionForm({
    schema: createSupplierSchema,
    defaultValues: () => ({ name: "", contact: "" }),
    action: createSupplier,
    successMessage: "Supplier added",
  });

  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
        <RHFInput name="name" label="Supplier name" autoComplete="off" />
        <RHFInput name="contact" label="Contact details (optional)" autoComplete="off" />
        <div className="sm:col-span-2">
          <FormActions label="Add supplier" pendingLabel="Adding…" />
        </div>
      </form>
    </FormProvider>
  );
}

export function EditSupplierForm({ supplier }: { supplier: { id: string; name: string; contact: string | null } }) {
  const { form, onSubmit } = useActionForm({
    schema: updateSupplierSchema,
    defaultValues: () => ({ id: supplier.id, name: supplier.name, contact: supplier.contact ?? "" }),
    action: updateSupplier,
    successMessage: "Supplier saved",
  });

  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <RHFInput name="name" label="Supplier name" autoComplete="off" />
        <RHFInput name="contact" label="Contact details" autoComplete="off" />
        <FormActions label="Save" pendingLabel="Saving…" variant="outline" />
      </form>
    </FormProvider>
  );
}
