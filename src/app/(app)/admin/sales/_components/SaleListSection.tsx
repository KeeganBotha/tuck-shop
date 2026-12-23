import Link from "next/link";
import { LoadMore } from "@/components/LoadMore";
import { MoneyText } from "@/components/MoneyText";
import { ResponsiveTable } from "@/components/ResponsiveTable";
import { formatShortDate } from "@/lib/server/dates";
import { EntryLink } from "../../_components/EntryLink";
import { METHOD_LABEL } from "../../_components/labels";
import { getSales } from "../_data/sales.service";

export async function SaleListSection({ limit }: { limit: number }) {
  const { sales, total } = await getSales(limit);

  return (
    <>
      <ResponsiveTable
        label="Sales"
        empty="No sales yet. They show here as customers check out, or when you record one."
        columns={[
          { key: "date", header: "Date" },
          { key: "customer", header: "Customer" },
          { key: "how", header: "Paid with" },
          { key: "total", header: "Total", align: "right" },
          { key: "links", header: "Details" },
        ]}
        rows={sales.map((sale) => ({
          id: sale.id,
          cells: {
            date: formatShortDate(sale.effectiveDate),
            customer: (
              <div>
                {sale.customerName ?? "Walk-up buyer"}
                {sale.channel === "ADMIN" && <p className="text-xs text-muted-foreground">Recorded by you</p>}
              </div>
            ),
            how: sale.paidDirectMethod ? METHOD_LABEL[sale.paidDirectMethod] : "Their account",
            total: <MoneyText cents={sale.totalCents} />,
            links: (
              <div className="flex flex-wrap justify-end gap-x-3 gap-y-1 md:justify-start">
                <Link href={`/admin/sales/${sale.id}`} className="font-medium underline underline-offset-4">
                  View sale
                </Link>
                <EntryLink entryId={sale.entryId} />
              </div>
            ),
          },
        }))}
      />
      <LoadMore limit={limit} shownCount={sales.length} totalCount={total} />
    </>
  );
}
