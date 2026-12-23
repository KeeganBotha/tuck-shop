"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { setCustomerStatus } from "../actions";

export function CustomerStatusButton({ customerAccountId, name, status }: { customerAccountId: string; name: string; status: "ACTIVE" | "DISABLED" }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const change = async (next: "ACTIVE" | "DISABLED") => {
    setError(null);
    const result = await setCustomerStatus({ customerAccountId, status: next });
    if (!result.ok) setError(result.message);
    else toast.success(next === "DISABLED" ? "Customer disabled" : "Customer enabled");
  };

  return (
    <div className="space-y-2">
      {status === "ACTIVE" ? (
        <ConfirmDialog
          trigger={
            <Button variant="outline" className="h-10 px-4">
              Disable customer
            </Button>
          }
          title={`Disable ${name}?`}
          description="They are signed out everywhere at once and cannot sign in or buy until you enable them again. Their balance and history stay."
          confirmLabel="Disable customer"
          onConfirm={() => change("DISABLED")}
        />
      ) : (
        <Button variant="outline" className="h-10 px-4" disabled={pending} onClick={() => startTransition(() => change("ACTIVE"))}>
          {pending ? "Enabling…" : "Enable customer"}
        </Button>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
