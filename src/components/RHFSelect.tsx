"use client";

import { useId } from "react";
import { Controller, useFormContext } from "react-hook-form";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

export type SelectOption = { value: string; label: string };

type Props = {
  name: string;
  label?: string;
  options: SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  containerClassName?: string;
  /** Runs after the form value changes, for forms whose other fields depend on this one. */
  onValueChange?: (value: string) => void;
};

// Shared RHF field for one choice from a list (UI.md §7). The form value is
// the option's string value; "" means nothing chosen yet.
export function RHFSelect({ name, label, options, placeholder = "Choose…", disabled, containerClassName, onValueChange }: Props) {
  const id = useId();
  const { control } = useFormContext();

  return (
    <Controller
      name={name}
      control={control}
      render={({ field, fieldState }) => (
        <div className={cn("min-w-0 space-y-2", containerClassName)}>
          {label && <Label htmlFor={id}>{label}</Label>}
          <Select
            items={options}
            value={field.value ? String(field.value) : null}
            onValueChange={(value) => {
              field.onChange(value ?? "");
              onValueChange?.(value ?? "");
            }}
            disabled={disabled}
          >
            <SelectTrigger id={id} ref={field.ref} onBlur={field.onBlur} aria-invalid={!!fieldState.error}
              // A long option is cut off with an ellipsis instead of widening the page.
              className="w-full min-w-0 *:data-[slot=select-value]:block *:data-[slot=select-value]:min-w-0 *:data-[slot=select-value]:truncate"
            >
              <SelectValue placeholder={placeholder} />
            </SelectTrigger>
            <SelectContent>
              {options.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {fieldState.error?.message && <p className="text-sm text-destructive">{fieldState.error.message}</p>}
        </div>
      )}
    />
  );
}
