"use client";

import { useId } from "react";
import { useFormContext } from "react-hook-form";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

type Props = React.ComponentProps<typeof Textarea> & {
  name: string;
  label?: string;
  containerClassName?: string;
};

// Shared RHF field for multi-line text (UI.md §7): label + textarea + error.
export function RHFTextarea({ name, label, containerClassName, id, ...props }: Props) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const {
    register,
    formState: { errors },
  } = useFormContext();
  const error = errors[name];
  const message = typeof error?.message === "string" ? error.message : undefined;

  return (
    <div className={cn("space-y-2", containerClassName)}>
      {label && <Label htmlFor={inputId}>{label}</Label>}
      <Textarea id={inputId} aria-invalid={!!error} {...props} {...register(name)} />
      {message && <p className="text-sm text-destructive">{message}</p>}
    </div>
  );
}
