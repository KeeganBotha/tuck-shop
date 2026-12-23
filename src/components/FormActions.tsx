"use client";

import { useFormContext } from "react-hook-form";
import { Button } from "@/components/ui/button";

// The tail of every form (UI.md §7): the non-field error, then the submit
// button, disabled with a changed label while the action runs.
export function FormActions({ label, pendingLabel, variant }: { label: string; pendingLabel: string; variant?: "default" | "destructive" | "outline" }) {
  const {
    formState: { errors, isSubmitting },
  } = useFormContext();

  return (
    <div className="space-y-3">
      {errors.root?.message && (
        <p role="alert" className="text-sm text-destructive">
          {errors.root.message}
        </p>
      )}
      <Button type="submit" variant={variant} disabled={isSubmitting} className="h-10 px-4">
        {isSubmitting ? pendingLabel : label}
      </Button>
    </div>
  );
}
