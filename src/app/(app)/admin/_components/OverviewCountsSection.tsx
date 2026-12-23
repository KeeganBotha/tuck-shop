import Link from "next/link";
import { getOverviewCounts } from "../_data/overview.service";

export async function OverviewCountsSection() {
  const counts = await getOverviewCounts();
  const tiles = [
    { label: "Payment claims waiting", value: counts.pendingClaims, href: "/admin/payments", action: "Review payments" },
    { label: "Correction requests open", value: counts.openRequests, href: "/admin/customers/requests", action: "Review requests" },
    { label: "Products low or out of stock", value: counts.lowStock, href: "/admin/stock", action: "Go to stock" },
    { label: "Stock counts waiting for approval", value: counts.draftCounts, href: "/admin/stock/count", action: "Review counts" },
    { label: "Customers invited", value: counts.customers, href: "/admin/customers", action: "Go to customers" },
  ];

  return (
    <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {tiles.map((tile) => (
        <div key={tile.label} className="flex flex-col gap-1 rounded-lg border border-border bg-card px-4 py-3 text-card-foreground">
          <dt className="text-sm text-muted-foreground">{tile.label}</dt>
          <dd className="text-2xl font-semibold tabular-nums">{tile.value}</dd>
          <dd>
            <Link href={tile.href} className="text-sm font-medium underline underline-offset-4">
              {tile.action}
            </Link>
          </dd>
        </div>
      ))}
    </dl>
  );
}
