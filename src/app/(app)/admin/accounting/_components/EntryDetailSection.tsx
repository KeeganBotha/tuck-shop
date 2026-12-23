import Link from "next/link";
import { notFound } from "next/navigation";
import { MoneyText } from "@/components/MoneyText";
import { ResponsiveTable } from "@/components/ResponsiveTable";
import { formatLongDate } from "@/lib/server/dates";
import { EVENT_TYPE_LABEL } from "../../_components/labels";
import { FormCard, PageHeader, Section } from "../../_components/PageHeader";
import { getEntry } from "../_data/accounting.service";
import { ReverseEntryForm } from "./ReverseEntryForm";

const blank = <span className="text-muted-foreground">-</span>;

export async function EntryDetailSection({ id }: { id: string }) {
  const entry = await getEntry(id);
  if (!entry) notFound();

  return (
    <>
      <PageHeader
        back={{ href: "/admin/accounting", label: "Journal" }}
        title={`Entry no. ${entry.sequence}`}
        description={`${EVENT_TYPE_LABEL[entry.eventType] ?? entry.eventType}, ${formatLongDate(entry.effectiveDate)}`}
      />
      <div className="flex flex-col gap-1 text-sm">
        <p className="break-words">{entry.description}</p>
        {entry.reason && <p className="break-words text-muted-foreground">Reason: {entry.reason}</p>}
        {entry.sourceHref && (
          <Link href={entry.sourceHref} className="w-fit font-medium underline underline-offset-4">
            View the sale behind this entry
          </Link>
        )}
        {entry.reversalOf && (
          <Link href={`/admin/accounting/entries/${entry.reversalOf.id}`} className="w-fit font-medium underline underline-offset-4">
            This reverses entry no. {entry.reversalOf.sequence}
          </Link>
        )}
        {entry.reversedBy && (
          <Link href={`/admin/accounting/entries/${entry.reversedBy.id}`} className="w-fit font-medium underline underline-offset-4">
            Reversed by entry no. {entry.reversedBy.sequence}
          </Link>
        )}
      </div>
      <ResponsiveTable
        label="Entry lines"
        empty="This entry has no lines."
        columns={[
          { key: "account", header: "Account" },
          { key: "debit", header: "Debit", align: "right" },
          { key: "credit", header: "Credit", align: "right" },
        ]}
        rows={[
          ...entry.lines.map((line) => ({
            id: line.id,
            cells: {
              account: (
                <div>
                  <span className="tabular-nums">{line.code}</span> {line.accountName}
                  {line.customerName && <p className="text-xs text-muted-foreground">{line.customerName}</p>}
                </div>
              ),
              debit: line.debitCents > 0 ? <MoneyText cents={line.debitCents} /> : blank,
              credit: line.creditCents > 0 ? <MoneyText cents={line.creditCents} /> : blank,
            },
          })),
          {
            id: "total",
            cells: {
              account: <span className="font-semibold">Total</span>,
              debit: <MoneyText cents={entry.totalCents} className="font-semibold" />,
              credit: <MoneyText cents={entry.totalCents} className="font-semibold" />,
            },
          },
        ]}
      />
      <Section title="Reverse this entry">
        {entry.reversalBlockedBy ? (
          <p className="max-w-prose text-sm text-muted-foreground">{entry.reversalBlockedBy}</p>
        ) : (
          <FormCard>
            <p className="mb-4 max-w-prose text-sm text-muted-foreground">
              A reversal posts a new entry dated today with every side swapped. The original stays, marked as reversed.
            </p>
            <ReverseEntryForm entryId={entry.id} />
          </FormCard>
        )}
      </Section>
    </>
  );
}
