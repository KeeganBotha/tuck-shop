import type { ReactNode } from "react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

export type Column = { key: string; header: string; align?: "left" | "right" };
export type Row = { id: string; cells: Record<string, ReactNode> };

type Props = {
  /** Names the table for screen readers. */
  label: string;
  columns: Column[];
  rows: Row[];
  /** Shown instead of the table when there are no rows: an invitation to act (UI.md §9). */
  empty: ReactNode;
};

// One data set, two layouts (SPEC routes): a real table from md up, and
// stacked label/value cards below. The page never scrolls sideways.
export function ResponsiveTable({ label, columns, rows, empty }: Props) {
  if (rows.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
        {empty}
      </div>
    );
  }

  return (
    <>
      <div className="hidden rounded-lg border border-border md:block">
        <Table aria-label={label}>
          <TableHeader>
            <TableRow>
              {columns.map((column) => (
                <TableHead key={column.key} className={cn(column.align === "right" && "text-right")}>
                  {column.header}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.id}>
                {columns.map((column) => (
                  <TableCell key={column.key} className={cn("whitespace-normal", column.align === "right" && "text-right")}>
                    {row.cells[column.key]}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <ul aria-label={label} className="flex flex-col gap-3 md:hidden">
        {rows.map((row) => (
          <li key={row.id} className="rounded-lg border border-border bg-card px-4 py-3 text-card-foreground">
            <dl className="flex flex-col gap-1.5">
              {columns.map((column) => (
                <div key={column.key} className="flex items-start justify-between gap-4">
                  <dt className="shrink-0 text-sm text-muted-foreground">{column.header}</dt>
                  <dd className="min-w-0 text-right text-sm break-words">{row.cells[column.key]}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </>
  );
}
