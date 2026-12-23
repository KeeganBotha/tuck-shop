import { FormCard, PageHeader } from "../../../_components/PageHeader";
import { NewProductForm } from "../../_components/ProductForm";

export default function NewProductPage() {
  return (
    <>
      <PageHeader
        back={{ href: "/admin/stock", label: "Stock" }}
        title="Add a product"
        description="A product can wait without a price. It cannot go on sale until it has one."
      />
      <FormCard>
        <NewProductForm />
      </FormCard>
    </>
  );
}
