import Link from "next/link";
import { getReceiveFormData } from "../_data/stock.service";
import { ReceiveStockForm } from "./ReceiveStockForm";

export async function ReceiveStockSection() {
  const { products, suppliers, lastCosts, today } = await getReceiveFormData();

  if (products.length === 0 || suppliers.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
        {products.length === 0 ? (
          <>
            Add a product first.{" "}
            <Link href="/admin/stock/products/new" className="font-medium text-foreground underline underline-offset-4">
              Add product
            </Link>
          </>
        ) : (
          <>
            Add a supplier first.{" "}
            <Link href="/admin/suppliers" className="font-medium text-foreground underline underline-offset-4">
              Add supplier
            </Link>
          </>
        )}
      </div>
    );
  }

  return (
    <ReceiveStockForm
      products={products.map((product) => ({ id: product.id, label: `${product.name} ${product.size}` }))}
      suppliers={suppliers.map(({ id, name }) => ({ id, name }))}
      lastCosts={lastCosts}
      today={today}
    />
  );
}
