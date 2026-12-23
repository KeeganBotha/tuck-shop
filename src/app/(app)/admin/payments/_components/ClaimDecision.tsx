"use client";

import { useState } from "react";
import { FormProvider } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { FormActions } from "@/components/FormActions";
import { RHFInput } from "@/components/RHFInput";
import { useActionForm } from "@/hooks/use-action-form";
import { approvePayment, rejectPayment } from "../actions";
import { approvePaymentSchema, rejectPaymentSchema } from "../_data/payments.schemas";

// One claim, two possible decisions. Approving is the only thing that moves
// the customer's balance (SPEC rule 4), so it asks for the reference the
// owner actually saw.
export function ClaimDecision({ paymentId }: { paymentId: string }) {
  const [mode, setMode] = useState<"approve" | "reject">("approve");

  return (
    <div className="flex flex-col gap-3">
      {mode === "approve" ? <ApproveForm paymentId={paymentId} /> : <RejectForm paymentId={paymentId} />}
      <Button
        type="button"
        variant="link"
        className="h-auto w-fit p-0 text-sm"
        onClick={() => setMode(mode === "approve" ? "reject" : "approve")}
      >
        {mode === "approve" ? "Reject this claim instead" : "Approve this claim instead"}
      </Button>
    </div>
  );
}

function ApproveForm({ paymentId }: { paymentId: string }) {
  const { form, onSubmit } = useActionForm({
    schema: approvePaymentSchema,
    defaultValues: () => ({ paymentId, externalRef: "" }),
    action: approvePayment,
    successMessage: "Payment approved",
  });
  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} noValidate className="space-y-3">
        <RHFInput name="externalRef" label="Reference as it shows on your statement (optional for cash)" autoComplete="off" />
        <FormActions label="Approve payment" pendingLabel="Approving…" />
      </form>
    </FormProvider>
  );
}

function RejectForm({ paymentId }: { paymentId: string }) {
  const { form, onSubmit } = useActionForm({
    schema: rejectPaymentSchema,
    defaultValues: () => ({ paymentId, reason: "" }),
    action: rejectPayment,
    successMessage: "Claim rejected",
  });
  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} noValidate className="space-y-3">
        <RHFInput name="reason" label="Why, in words the customer will read" autoComplete="off" />
        <FormActions label="Reject claim" pendingLabel="Rejecting…" variant="destructive" />
      </form>
    </FormProvider>
  );
}
