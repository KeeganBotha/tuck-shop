import { formatZAR } from "@/lib/shared/money";
import { getBalance } from "../_data/account.service";

// The balance in the customer's words (SPEC routes): credit, owing or
// settled, in text. Never the words debit or credit-side, never colour alone.
export async function BalanceChip() {
  const balance = await getBalance();
  const headline =
    balance.balanceCents > 0
      ? `Available credit ${formatZAR(balance.balanceCents)}`
      : balance.balanceCents < 0
        ? `You owe ${formatZAR(balance.owedCents)}`
        : "Settled";
  const tabLeftCents = Math.max(0, balance.creditLimitCents - balance.owedCents);

  return (
    <div className="rounded-lg border border-border bg-card px-4 py-3 text-card-foreground">
      <p className="text-base font-semibold tabular-nums">{headline}</p>
      {balance.creditLimitCents > 0 && (
        <p className="text-sm text-muted-foreground tabular-nums">
          {formatZAR(tabLeftCents)} left on your tab of {formatZAR(balance.creditLimitCents)}
        </p>
      )}
    </div>
  );
}
