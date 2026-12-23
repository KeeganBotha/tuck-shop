"use client";

import { useForm, type DefaultValues, type FieldValues, type Path, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import type { z } from "zod";
import type { ActionResult } from "@/lib/action-result";

type Options<S extends z.ZodType<FieldValues, FieldValues>, T> = {
  schema: S;
  /** Called for every reset too, so a fresh request id is minted each time. */
  defaultValues: () => DefaultValues<z.input<S>>;
  action: (input: z.output<S>) => Promise<ActionResult<T>>;
  /** Named after the action: "Customer invited" (UI.md §9). */
  successMessage?: string;
  onSuccess?: (data: T) => void;
};

/**
 * The canonical form wiring (UI.md §7) in one place: zodResolver with the
 * feature's schema, the action call, server field errors mapped back onto
 * their fields, any other failure onto the form root, a toast and a reset on
 * success. Feature forms compose RHF fields around it.
 */
export function useActionForm<S extends z.ZodType<FieldValues, FieldValues>, T>(options: Options<S, T>) {
  type Input = z.input<S>;
  type Output = z.output<S>;
  const form = useForm<Input, unknown, Output>({
    resolver: zodResolver(options.schema) as unknown as Resolver<Input, unknown, Output>,
    defaultValues: options.defaultValues(),
  });

  const onSubmit = form.handleSubmit(async (data) => {
    const result = await options.action(data);
    if (result.ok) {
      if (options.successMessage) toast.success(options.successMessage);
      form.reset(options.defaultValues());
      options.onSuccess?.(result.data);
      return;
    }
    if (result.fieldErrors && Object.keys(result.fieldErrors).length > 0) {
      for (const [field, messages] of Object.entries(result.fieldErrors)) {
        form.setError(field as Path<Input>, { type: "server", message: messages[0] });
      }
    } else {
      form.setError("root", { type: "server", message: result.message });
    }
  });

  return { form, onSubmit };
}
