import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { ResponsiveTable } from "@/components/ResponsiveTable";
import { formatLongDate } from "@/lib/server/dates";
import { PageHeader } from "../../_components/PageHeader";
import { getStockCount } from "../_data/stock.service";
import { CountDecision } from "./CountDecision";

const STATUS = { DRAFT: "Waiting for approval", APPROVED: "Approved", DISCARDED: "Discarded" } as const;

export async function CountDetailSection({ id }: { id: string }) {
  const count = await getStockCount(id);
  if (!count) notFound();
  const differences = count.lines.filter((line) => line.counted !== line.expected);

  return (
    <>
      <PageHeader
        back={{ href: "/admin/stock/count", label: "Count stock" }}
        title={`Count on ${formatLongDate(count.countedOn)}`}
        description={
          count.status === "DRAFT"
            ? "Approving posts each shortage as a stock loss and each surplus as a gain, at cost. It can be done once."
            : undefined
        }
      />
      <Badge variant={count.status === "DRAFT" ? "secondary" : "outline"} className="w-fit">
        {STATUS[count.status]}
      </Badge>
      <ResponsiveTable
        label="Counted products"
        empty="This count has no lines."
        columns={[
          { key: "name", header: "Product" },
          { key: "expected", header: "Books said", align: "right" },
          { key: "counted", header: "Counted", align: "right" },
          { key: "difference", header: "Difference" },
          { key: "reason", header: "Reason" },
        ]}
        rows={count.lines.map((line) => {
          const diff = line.counted - line.expected;
          return {
            id: line.productId,
            cells: {
              name: line.name,
              expected: <span className="tabular-nums">{line.expected}</span>,
              counted: <span className="tabular-nums">{line.counted}</span>,
              difference: diff === 0 ? <span className="text-muted-foreground">None</span> : diff < 0 ? `${-diff} short` : `${diff} over`,
              reason: line.reason ? <span className="break-words">{line.reason}</span> : <span className="text-muted-foreground">None</span>,
            },
          };
        })}
      />
      {count.status === "DRAFT" && <CountDecision countId={count.id} differences={differences.length} />}
    </>
  );
}
