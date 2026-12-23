"use client";

import { useRouter } from "next/navigation";
import { FormProvider } from "react-hook-form";
import { FormActions } from "@/components/FormActions";
import { RHFCheckbox } from "@/components/RHFCheckbox";
import { RHFInput } from "@/components/RHFInput";
import { RHFSelect } from "@/components/RHFSelect";
import { useActionForm } from "@/hooks/use-action-form";
import { createProduct, updateProduct } from "../actions";
import { CATEGORY_LABEL, PRODUCT_CATEGORIES, type ProductAdminDto } from "../_data/products.types";
import { createProductSchema, updateProductSchema } from "../_data/stock.schemas";

const CATEGORIES = PRODUCT_CATEGORIES.map((value) => ({ value, label: CATEGORY_LABEL[value] }));

function Fields() {
  return (
    <>
      <RHFInput name="name" label="Name" autoComplete="off" />
      <RHFInput name="size" label="Size, for example 330ml" autoComplete="off" />
      <RHFInput name="sku" label="Stock code, for example DRK-COKE-330" autoComplete="off" />
      <RHFSelect name="category" label="Category" options={CATEGORIES} />
      <RHFInput name="price" label="Selling price in rand" inputMode="decimal" autoComplete="off" />
      <RHFInput name="lowStockThreshold" label="Warn when stock falls to" inputMode="numeric" autoComplete="off" />
      <RHFCheckbox name="active" label="On sale in the shop" containerClassName="sm:col-span-2" />
    </>
  );
}

export function NewProductForm() {
  const router = useRouter();
  const { form, onSubmit } = useActionForm({
    schema: createProductSchema,
    defaultValues: () => ({ sku: "", name: "", size: "", category: "DRINKS" as const, price: "", lowStockThreshold: "5", active: false }),
    action: createProduct,
    successMessage: "Product added",
    onSuccess: () => router.push("/admin/stock"),
  });

  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
        <Fields />
        <div className="sm:col-span-2">
          <FormActions label="Add product" pendingLabel="Adding…" />
        </div>
      </form>
    </FormProvider>
  );
}

export function EditProductForm({ product }: { product: ProductAdminDto }) {
  const router = useRouter();
  const { form, onSubmit } = useActionForm({
    schema: updateProductSchema,
    defaultValues: () => ({
      id: product.id,
      sku: product.sku,
      name: product.name,
      size: product.size,
      category: product.category as (typeof PRODUCT_CATEGORIES)[number],
      price: product.priceCents === null ? "" : (product.priceCents / 100).toFixed(2),
      lowStockThreshold: String(product.lowStockThreshold),
      active: product.active,
    }),
    action: updateProduct,
    successMessage: "Product saved",
    onSuccess: () => router.push("/admin/stock"),
  });

  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
        <Fields />
        <div className="sm:col-span-2">
          <FormActions label="Save product" pendingLabel="Saving…" />
        </div>
      </form>
    </FormProvider>
  );
}
