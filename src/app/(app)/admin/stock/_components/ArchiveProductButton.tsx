"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { archiveProduct } from "../actions";

export function ArchiveProductButton({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="space-y-2">
      <ConfirmDialog
        trigger={
          <Button variant="outline" className="h-10 px-4">
            Archive product
          </Button>
        }
        title={`Archive ${name}?`}
        description="It leaves the shop and your product list for good. Past sales and receipts keep it. This cannot be undone."
        confirmLabel="Archive product"
        onConfirm={async () => {
          setError(null);
          const result = await archiveProduct({ id });
          if (!result.ok) return setError(result.message);
          toast.success("Product archived");
          router.push("/admin/stock");
        }}
      />
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
