import { LoadMore } from "@/components/LoadMore";
import { MoneyText } from "@/components/MoneyText";
import { ResponsiveTable } from "@/components/ResponsiveTable";
import { formatShortDate } from "@/lib/server/dates";
import { EntryLink } from "../../_components/EntryLink";
import { CASH_EVENT_LABEL } from "../../_components/labels";
import { getCashEvents } from "../_data/money.service";

export async function CashEventListSection({ limit }: { limit: number }) {
  const { events, total } = await getCashEvents(limit);

  return (
    <>
      <ResponsiveTable
        label="Money events"
        empty="No money events yet. Record the first one above."
        columns={[
          { key: "date", header: "Date" },
          { key: "kind", header: "What happened" },
          { key: "description", header: "Description" },
          { key: "amount", header: "Amount", align: "right" },
          { key: "entry", header: "Journal" },
        ]}
        rows={events.map((event) => ({
          id: event.id,
          cells: {
            date: formatShortDate(event.effectiveDate),
            kind: CASH_EVENT_LABEL[event.kind],
            description: <span className="break-words">{event.description}</span>,
            amount: (
              <div>
                <MoneyText cents={event.amountCents} />
                {event.feeCents > 0 && (
                  <p className="text-xs text-muted-foreground">
                    fee <MoneyText cents={event.feeCents} />
                  </p>
                )}
              </div>
            ),
            entry: <EntryLink entryId={event.entryId} />,
          },
        }))}
      />
      <LoadMore limit={limit} shownCount={events.length} totalCount={total} />
    </>
  );
}
