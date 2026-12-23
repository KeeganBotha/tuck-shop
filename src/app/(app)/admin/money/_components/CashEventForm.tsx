"use client";

import { FormProvider, useWatch } from "react-hook-form";
import { FormActions } from "@/components/FormActions";
import { RHFInput } from "@/components/RHFInput";
import { RHFSelect } from "@/components/RHFSelect";
import { useActionForm } from "@/hooks/use-action-form";
import { CASH_EVENT_LABEL, EXPENSE_LABEL, SOURCE_LABEL, options } from "../../_components/labels";
import { recordCashEvent } from "../actions";
import { cashEventSchema } from "../_data/money.schemas";
import { CASH_EVENT_KINDS, EXPENSE_CODES, type CashEventKind } from "../_data/money.types";

const KINDS = options(CASH_EVENT_LABEL, CASH_EVENT_KINDS);
const POCKETS = options(SOURCE_LABEL, ["CASH_BOX", "BANK"]);
// Which pockets each kind may be paid from mirrors the engine's rules.
const EXPENSE_FROM = [...options(SOURCE_LABEL, ["CASH_BOX", "BANK"]), { value: "PAYABLE", label: "Not paid yet (owed)" }];
const SUPPLIER_FROM = options(SOURCE_LABEL, ["CASH_BOX", "BANK", "OWNER_PERSONAL"]);
const EXPENSES = EXPENSE_CODES.map((code) => ({ value: String(code), label: EXPENSE_LABEL[code] }));

const HELP: Record<CashEventKind, string> = {
  OWNER_CONTRIBUTION: "Money you put into the shop. It is not income.",
  OWNER_DRAWING: "Money you take out of the shop for yourself. It is not an expense.",
  EXPENSE: "A cost of running the shop that is not stock. Stock is entered under Receive stock.",
  SUPPLIER_PAYMENT: "Paying off stock you received on account.",
  ZAPPER_SETTLEMENT: "Zapper paid out to your bank. Enter the full amount customers paid, and the fee Zapper kept.",
  TRANSFER: "Moving money between the cash box and the bank. The shop is no richer or poorer.",
};

type Pocket = "" | "CASH_BOX" | "BANK";
const FROM_DEFAULT: Record<CashEventKind, Pocket> = {
  OWNER_CONTRIBUTION: "",
  OWNER_DRAWING: "CASH_BOX",
  EXPENSE: "CASH_BOX",
  SUPPLIER_PAYMENT: "CASH_BOX",
  ZAPPER_SETTLEMENT: "",
  TRANSFER: "CASH_BOX",
};
const TO_DEFAULT: Record<CashEventKind, Pocket> = {
  OWNER_CONTRIBUTION: "CASH_BOX",
  OWNER_DRAWING: "",
  EXPENSE: "",
  SUPPLIER_PAYMENT: "",
  ZAPPER_SETTLEMENT: "",
  TRANSFER: "BANK",
};

// One form for every kind of money event. Fields that do not apply to the
// chosen kind are hidden and sent empty; the server enforces each kind's rules.
export function CashEventForm({ suppliers, today }: { suppliers: { id: string; name: string }[]; today: string }) {
  const { form, onSubmit } = useActionForm({
    schema: cashEventSchema,
    defaultValues: () => ({
      requestId: crypto.randomUUID(),
      kind: "EXPENSE" as CashEventKind,
      amount: "",
      fee: "",
      fromSource: "CASH_BOX" as Pocket,
      toSource: "" as Pocket,
      expenseCode: "",
      supplierId: "",
      description: "",
      date: today,
    }),
    action: recordCashEvent,
    successMessage: "Money event recorded",
  });
  const kind = useWatch({ control: form.control, name: "kind" }) as CashEventKind;

  // Each kind uses different fields: start the dependent ones from that kind's defaults.
  const onKindChange = (value: string) => {
    const next = value as CashEventKind;
    form.setValue("fromSource", FROM_DEFAULT[next]);
    form.setValue("toSource", TO_DEFAULT[next]);
    form.setValue("expenseCode", "");
    form.setValue("supplierId", "");
    form.setValue("fee", "");
    form.clearErrors();
  };

  const showFrom = kind === "OWNER_DRAWING" || kind === "EXPENSE" || kind === "SUPPLIER_PAYMENT" || kind === "TRANSFER";
  const showTo = kind === "OWNER_CONTRIBUTION" || kind === "TRANSFER";

  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2 sm:col-span-2">
          <RHFSelect name="kind" label="What happened" options={KINDS} onValueChange={onKindChange} />
          <p className="text-sm text-muted-foreground">{HELP[kind]}</p>
        </div>
        <RHFInput name="amount" label="Amount in rand" inputMode="decimal" autoComplete="off" />
        <RHFInput name="date" label="Date" type="date" max={today} />
        {showFrom && <RHFSelect name="fromSource" label="Paid from" options={kind === "EXPENSE" ? EXPENSE_FROM : kind === "SUPPLIER_PAYMENT" ? SUPPLIER_FROM : POCKETS} />}
        {showTo && <RHFSelect name="toSource" label="Goes into" options={POCKETS} />}
        {kind === "EXPENSE" && <RHFSelect name="expenseCode" label="Kind of expense" placeholder="Choose an expense" options={EXPENSES} />}
        {kind === "SUPPLIER_PAYMENT" && (
          <RHFSelect
            name="supplierId"
            label="Supplier"
            placeholder="Choose a supplier"
            options={suppliers.map((supplier) => ({ value: supplier.id, label: supplier.name }))}
          />
        )}
        {kind === "ZAPPER_SETTLEMENT" && <RHFInput name="fee" label="Fee Zapper kept, in rand" inputMode="decimal" autoComplete="off" />}
        <RHFInput name="description" label="Description" autoComplete="off" containerClassName="sm:col-span-2" />
        <div className="sm:col-span-2">
          <FormActions label="Record money event" pendingLabel="Recording…" />
        </div>
      </form>
    </FormProvider>
  );
}
