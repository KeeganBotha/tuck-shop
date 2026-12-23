import { LoadMore } from "@/components/LoadMore";
import { MoneyText } from "@/components/MoneyText";
import { ResponsiveTable } from "@/components/ResponsiveTable";
import { formatShortDate } from "@/lib/server/dates";
import { EntryLink } from "../../_components/EntryLink";
import { getReceipts } from "../_data/stock.service";

export async function ReceiptListSection({ limit }: { limit: number }) {
  const { receipts, total } = await getReceipts(limit);

  return (
    <>
      <ResponsiveTable
        label="Stock receipts"
        empty="No stock received yet."
        columns={[
          { key: "date", header: "Received" },
          { key: "supplier", header: "Supplier" },
          { key: "invoice", header: "Invoice" },
          { key: "lines", header: "Products", align: "right" },
          { key: "total", header: "Total", align: "right" },
          { key: "entry", header: "Journal" },
        ]}
        rows={receipts.map((receipt) => ({
          id: receipt.id,
          cells: {
            date: formatShortDate(receipt.receivedOn),
            supplier: receipt.supplierName,
            invoice: <span className="break-all">{receipt.invoiceRef}</span>,
            lines: <span className="tabular-nums">{receipt.lineCount}</span>,
            total: <MoneyText cents={receipt.totalCents} />,
            entry: <EntryLink entryId={receipt.entryId} />,
          },
        }))}
      />
      <LoadMore limit={limit} shownCount={receipts.length} totalCount={total} />
    </>
  );
}
