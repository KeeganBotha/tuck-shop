import { formatZAR } from "@/lib/shared/money";
import { getStorefront } from "../_data/shop.service";

// What is on sale right now, read-only. The cart and checkout arrive with
// the storefront; this section already reads the same quote they will use.
export async function ProductListSection() {
  const { products } = await getStorefront();

  if (products.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
        Nothing is on sale yet. Check back once the fridge is stocked.
      </p>
    );
  }

  return (
    <ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
      {products.map((product) => (
        <li key={product.id} className="flex items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <p className="truncate font-medium text-foreground">{product.name}</p>
            <p className="text-sm text-muted-foreground">
              {product.size} ·{" "}
              {product.available === 0 ? "Out of stock" : product.runningLow ? "Running low" : "In stock"}
            </p>
          </div>
          <p className="font-medium text-foreground tabular-nums">{formatZAR(product.priceCents)}</p>
        </li>
      ))}
    </ul>
  );
}
