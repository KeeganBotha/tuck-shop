import { formatZAR } from "@/lib/shared/money";
import { cn } from "@/lib/utils";

// Money on screen: always through formatZAR, always tabular figures so
// columns line up (SPEC rule 10).
export function MoneyText({ cents, className }: { cents: number; className?: string }) {
  return <span className={cn("tabular-nums whitespace-nowrap", className)}>{formatZAR(cents)}</span>;
}
