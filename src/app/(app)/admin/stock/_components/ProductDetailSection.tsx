import { notFound } from "next/navigation";
import { MoneyText } from "@/components/MoneyText";
import { FormCard, PageHeader, Section } from "../../_components/PageHeader";
import { getProduct } from "../_data/stock.service";
import { ArchiveProductButton } from "./ArchiveProductButton";
import { EditProductForm } from "./ProductForm";

export async function ProductDetailSection({ id }: { id: string }) {
  const product = await getProduct(id);
  if (!product || product.archived) notFound();

  return (
    <>
      <PageHeader
        back={{ href: "/admin/stock", label: "Stock" }}
        title={`${product.name} ${product.size}`}
        description={
          <>
            {product.quantity} in stock, worth <MoneyText cents={product.valueCents} /> at cost. Changing the price takes effect
            at once; anyone part-way through checkout is asked to review their cart.
          </>
        }
      />
      <FormCard>
        <EditProductForm product={product} />
      </FormCard>
      <Section title="Archive">
        <FormCard>
          <ArchiveProductButton id={product.id} name={product.name} />
        </FormCard>
      </Section>
    </>
  );
}
