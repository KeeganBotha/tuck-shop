import { formatZAR } from "@/lib/shared/money";

// A customer's balance in words, never by colour or sign alone.
export function BalanceText({ balanceCents }: { balanceCents: number }) {
  if (balanceCents === 0) return <span className="text-muted-foreground">Settled</span>;
  return (
    <span className="tabular-nums whitespace-nowrap">
      {balanceCents > 0 ? `${formatZAR(balanceCents)} in credit` : `Owes ${formatZAR(-balanceCents)}`}
    </span>
  );
}
