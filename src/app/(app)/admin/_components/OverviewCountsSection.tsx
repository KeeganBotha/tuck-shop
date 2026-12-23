import { getOverviewCounts } from "../_data/overview.service";

export async function OverviewCountsSection() {
  const counts = await getOverviewCounts();
  const tiles = [
    { label: "Customers invited", value: counts.customers },
    { label: "Payment claims waiting", value: counts.pendingClaims },
  ];

  return (
    <dl className="grid gap-3 sm:grid-cols-2">
      {tiles.map((tile) => (
        <div key={tile.label} className="rounded-lg border border-border bg-card px-4 py-3 text-card-foreground">
          <dt className="text-sm text-muted-foreground">{tile.label}</dt>
          <dd className="text-2xl font-semibold tabular-nums">{tile.value}</dd>
        </div>
      ))}
    </dl>
  );
}
