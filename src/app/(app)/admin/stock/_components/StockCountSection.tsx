import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { formatShortDate } from "@/lib/server/dates";
import { Section } from "../../_components/PageHeader";
import { getProducts, getStockCounts } from "../_data/stock.service";
import { StockCountForm } from "./StockCountForm";

export async function StockCountSection() {
  const [products, counts] = await Promise.all([getProducts(), getStockCounts(10)]);

  return (
    <>
      {counts.length > 0 && (
        <Section title="Recent counts">
          <ul className="flex flex-col gap-2">
            {counts.map((count) => {
              const differences = count.lines.filter((line) => line.counted !== line.expected).length;
              return (
                <li key={count.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-4 py-3 text-sm">
                  <Link href={`/admin/stock/count/${count.id}`} className="font-medium underline underline-offset-4">
                    Count on {formatShortDate(count.countedOn)}
                  </Link>
                  <span className="flex items-center gap-2 text-muted-foreground">
                    {differences === 0 ? "No differences" : differences === 1 ? "1 difference" : `${differences} differences`}
                    <Badge variant={count.status === "DRAFT" ? "secondary" : "outline"}>
                      {count.status === "DRAFT" ? "Waiting for approval" : "Approved"}
                    </Badge>
                  </span>
                </li>
              );
            })}
          </ul>
        </Section>
      )}
      <Section title="New count">
        {products.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
            Add products before counting stock.
          </div>
        ) : (
          <StockCountForm
            products={products.map((product) => ({ id: product.id, label: `${product.name} ${product.size}`, expected: product.quantity }))}
          />
        )}
      </Section>
    </>
  );
}
