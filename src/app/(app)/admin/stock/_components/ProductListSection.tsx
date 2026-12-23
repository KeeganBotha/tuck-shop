import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { MoneyText } from "@/components/MoneyText";
import { ResponsiveTable } from "@/components/ResponsiveTable";
import { CATEGORY_LABEL, type ProductCategory } from "../_data/products.types";
import { getProducts } from "../_data/stock.service";

export async function ProductListSection() {
  const products = await getProducts();
  const stockValue = products.reduce((sum, product) => sum + product.valueCents, 0);

  return (
    <>
      <ResponsiveTable
        label="Products"
        empty="No products yet. Add the first one, then receive stock for it."
        columns={[
          { key: "name", header: "Product" },
          { key: "price", header: "Price", align: "right" },
          { key: "quantity", header: "In stock", align: "right" },
          { key: "value", header: "Stock at cost", align: "right" },
          { key: "state", header: "State" },
        ]}
        rows={products.map((product) => ({
          id: product.id,
          cells: {
            name: (
              <div>
                <Link href={`/admin/stock/products/${product.id}`} className="font-medium underline underline-offset-4">
                  {product.name} {product.size}
                </Link>
                <p className="text-xs text-muted-foreground">
                  {product.sku} · {CATEGORY_LABEL[product.category as ProductCategory] ?? product.category}
                </p>
              </div>
            ),
            price: product.priceCents === null ? <span className="text-muted-foreground">No price yet</span> : <MoneyText cents={product.priceCents} />,
            quantity: <span className="tabular-nums">{product.quantity}</span>,
            value: <MoneyText cents={product.valueCents} />,
            state: (
              <div className="flex flex-wrap justify-end gap-1 md:justify-start">
                <Badge variant={product.active ? "secondary" : "outline"}>{product.active ? "On sale" : "Not on sale"}</Badge>
                {product.quantity === 0 ? (
                  <Badge variant="outline">Out of stock</Badge>
                ) : (
                  product.quantity <= product.lowStockThreshold && <Badge variant="outline">Low stock</Badge>
                )}
              </div>
            ),
          },
        }))}
      />
      {products.length > 0 && (
        <p className="text-sm text-muted-foreground">
          All stock on hand, at cost: <MoneyText cents={stockValue} className="font-medium text-foreground" />
        </p>
      )}
    </>
  );
}
