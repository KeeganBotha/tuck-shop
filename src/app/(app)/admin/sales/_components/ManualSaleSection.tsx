import Link from "next/link";
import { getSaleFormData } from "../_data/sales.service";
import { ManualSaleForm } from "./ManualSaleForm";

export async function ManualSaleSection() {
  const { customers, products, quoteVersion } = await getSaleFormData();
  const sellable = products.filter((product) => product.stockQuantity > 0);

  if (sellable.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
        Nothing is on sale and in stock.{" "}
        <Link href="/admin/stock" className="font-medium text-foreground underline underline-offset-4">
          Go to stock
        </Link>
      </div>
    );
  }

  return (
    <ManualSaleForm
      key={quoteVersion}
      customers={customers}
      quoteVersion={quoteVersion}
      products={sellable.map((product) => ({
        id: product.id,
        label: `${product.name} ${product.size}`,
        priceCents: product.priceCents,
        stockQuantity: product.stockQuantity,
      }))}
    />
  );
}
