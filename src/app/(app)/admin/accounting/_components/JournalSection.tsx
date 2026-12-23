import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { LoadMore } from "@/components/LoadMore";
import { MoneyText } from "@/components/MoneyText";
import { ResponsiveTable } from "@/components/ResponsiveTable";
import { formatShortDate } from "@/lib/server/dates";
import { EVENT_TYPE_LABEL } from "../../_components/labels";
import { getJournal } from "../_data/accounting.service";

export async function JournalSection({ limit }: { limit: number }) {
  const { entries, total } = await getJournal(limit);

  return (
    <>
      <ResponsiveTable
        label="Journal entries"
        empty="No journal entries yet. Every sale, payment and receipt posts one."
        columns={[
          { key: "number", header: "Entry" },
          { key: "date", header: "Date" },
          { key: "type", header: "Event" },
          { key: "description", header: "Description" },
          { key: "amount", header: "Amount", align: "right" },
        ]}
        rows={entries.map((entry) => ({
          id: entry.id,
          cells: {
            number: (
              <Link href={`/admin/accounting/entries/${entry.id}`} className="font-medium underline underline-offset-4">
                No. {entry.sequence}
              </Link>
            ),
            date: formatShortDate(entry.effectiveDate),
            type: (
              <div className="flex flex-wrap justify-end gap-1 md:justify-start">
                {EVENT_TYPE_LABEL[entry.eventType] ?? entry.eventType}
                {entry.reversed && <Badge variant="outline">Reversed</Badge>}
              </div>
            ),
            description: <span className="break-words">{entry.description}</span>,
            amount: <MoneyText cents={entry.totalCents} />,
          },
        }))}
      />
      <LoadMore limit={limit} shownCount={entries.length} totalCount={total} />
    </>
  );
}
