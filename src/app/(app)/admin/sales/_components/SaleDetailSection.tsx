import Link from "next/link";
import { notFound } from "next/navigation";
import { MoneyText } from "@/components/MoneyText";
import { ResponsiveTable } from "@/components/ResponsiveTable";
import { formatLongDate } from "@/lib/server/dates";
import { EntryLink } from "../../_components/EntryLink";
import { METHOD_LABEL } from "../../_components/labels";
import { FormCard, PageHeader, Section } from "../../_components/PageHeader";
import { getSale } from "../_data/sales.service";
import { ReturnForm } from "./ReturnForm";

const REFUND_LABEL = { ACCOUNT: "onto their account", CASH_BOX: "in cash", BANK: "by EFT" } as const;

export async function SaleDetailSection({ id }: { id: string }) {
  const detail = await getSale(id);
  if (!detail) notFound();
  const { sale, customerName, entryId, returnedByLine, returns } = detail;
  const returnable = sale.lines
    .map((line) => ({ saleLineId: line.id, label: line.nameSnapshot, returnable: line.quantity - (returnedByLine[line.id] ?? 0) }))
    .filter((line) => line.returnable > 0);

  const paidHow = [
    sale.paidDirectCents > 0 && sale.paidDirectMethod && { label: `Paid by ${METHOD_LABEL[sale.paidDirectMethod]}`, cents: sale.paidDirectCents },
    sale.prepaidAppliedCents > 0 && { label: "From prepaid credit", cents: sale.prepaidAppliedCents },
    sale.receivableCents > 0 && { label: "Put on the tab", cents: sale.receivableCents },
  ].filter((row): row is { label: string; cents: number } => !!row);

  return (
    <>
      <PageHeader
        back={{ href: "/admin/sales", label: "Sales" }}
        title={`Sale on ${formatLongDate(sale.effectiveDate)}`}
        description={
          sale.customerAccountId ? (
            <Link href={`/admin/customers/${sale.customerAccountId}`} className="underline underline-offset-4">
              {customerName ?? "Customer"}
            </Link>
          ) : (
            "Walk-up buyer, no account"
          )
        }
      />
      <ResponsiveTable
        label="Items sold"
        empty="This sale has no lines."
        columns={[
          { key: "name", header: "Item" },
          { key: "quantity", header: "Quantity", align: "right" },
          { key: "price", header: "Price each", align: "right" },
          { key: "total", header: "Line total", align: "right" },
          { key: "cost", header: "Cost to you", align: "right" },
          { key: "returned", header: "Returned", align: "right" },
        ]}
        rows={sale.lines.map((line) => ({
          id: line.id,
          cells: {
            name: line.nameSnapshot,
            quantity: <span className="tabular-nums">{line.quantity}</span>,
            price: <MoneyText cents={line.unitPriceCents} />,
            total: <MoneyText cents={line.lineTotalCents} />,
            cost: <MoneyText cents={line.costCents} />,
            returned: <span className="tabular-nums">{returnedByLine[line.id] ?? 0}</span>,
          },
        }))}
      />
      <dl className="flex flex-col gap-1.5 rounded-lg border border-border bg-card px-4 py-3 text-sm text-card-foreground">
        <div className="flex justify-between gap-4 text-base font-semibold">
          <dt>Total</dt>
          <dd><MoneyText cents={sale.totalCents} /></dd>
        </div>
        {paidHow.map((row) => (
          <div key={row.label} className="flex justify-between gap-4">
            <dt className="text-muted-foreground">{row.label}</dt>
            <dd><MoneyText cents={row.cents} /></dd>
          </div>
        ))}
        <div className="flex justify-between gap-4">
          <dt className="text-muted-foreground">Gross profit</dt>
          <dd><MoneyText cents={sale.totalCents - sale.costCents} /></dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-muted-foreground">Journal</dt>
          <dd><EntryLink entryId={entryId} /></dd>
        </div>
      </dl>
      {returns.length > 0 && (
        <Section title="Returns on this sale">
          <ul className="flex flex-col gap-2">
            {returns.map((ret) => (
              <li key={ret.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-4 py-3 text-sm">
                <span className="min-w-0 break-words">
                  <MoneyText cents={ret.amountCents} className="font-medium" /> refunded {REFUND_LABEL[ret.refundTo]}. {ret.reason}
                </span>
                <EntryLink entryId={ret.entryId} />
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Section title="Record a return">
        {returnable.length === 0 ? (
          <p className="text-sm text-muted-foreground">Everything on this sale has already been returned.</p>
        ) : (
          <FormCard>
            <ReturnForm key={returns.length} saleId={sale.id} hasAccount={sale.customerAccountId !== null} lines={returnable} />
          </FormCard>
        )}
      </Section>
    </>
  );
}
