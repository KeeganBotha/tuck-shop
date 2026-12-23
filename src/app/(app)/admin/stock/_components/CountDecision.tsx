"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { approveStockCount, discardStockCount } from "../actions";

export function CountDecision({ countId, differences }: { countId: string; differences: number }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const approve = () =>
    startTransition(async () => {
      setError(null);
      const result = await approveStockCount({ countId });
      if (!result.ok) return setError(result.message);
      toast.success("Count approved");
    });

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <Button className="h-10 px-4" disabled={pending} onClick={approve}>
          {pending ? "Approving…" : differences === 0 ? "Approve count" : "Approve count and post differences"}
        </Button>
        <ConfirmDialog
          trigger={
            <Button variant="outline" className="h-10 px-4" disabled={pending}>
              Discard count
            </Button>
          }
          title="Discard this count?"
          description="Nothing was posted, so nothing changes. You will need to count again."
          confirmLabel="Discard count"
          onConfirm={async () => {
            setError(null);
            const result = await discardStockCount({ countId });
            if (!result.ok) return setError(result.message);
            toast.success("Count discarded");
            router.push("/admin/stock/count");
          }}
        />
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
