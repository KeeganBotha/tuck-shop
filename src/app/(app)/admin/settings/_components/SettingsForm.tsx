"use client";

import { FormProvider } from "react-hook-form";
import { FormActions } from "@/components/FormActions";
import { RHFTextarea } from "@/components/RHFTextarea";
import { useActionForm } from "@/hooks/use-action-form";
import { updateSettings } from "../actions";
import { settingsSchema, type SettingsPayload } from "../_data/settings.schemas";

export function SettingsForm({ settings }: { settings: SettingsPayload }) {
  const { form, onSubmit } = useActionForm({
    schema: settingsSchema,
    defaultValues: () => settings,
    action: updateSettings,
    successMessage: "Payment instructions saved",
  });

  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <RHFTextarea name="eftInstructions" label="Paying by EFT" rows={4} />
        <RHFTextarea name="zapperInstructions" label="Paying by Zapper" rows={3} />
        <RHFTextarea name="cashInstructions" label="Paying in cash" rows={3} />
        <FormActions label="Save instructions" pendingLabel="Saving…" />
      </form>
    </FormProvider>
  );
}
