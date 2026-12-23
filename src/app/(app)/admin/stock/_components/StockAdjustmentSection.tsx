import { getProducts } from "../_data/stock.service";
import { StockAdjustmentForm } from "./StockAdjustmentForm";

export async function StockAdjustmentSection() {
  const inStock = (await getProducts()).filter((product) => product.quantity > 0);
  if (inStock.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
        Nothing is in stock, so there is nothing to write off.
      </div>
    );
  }
  return (
    <StockAdjustmentForm
      products={inStock.map((product) => ({ id: product.id, label: `${product.name} ${product.size} (${product.quantity} in stock)` }))}
    />
  );
}
