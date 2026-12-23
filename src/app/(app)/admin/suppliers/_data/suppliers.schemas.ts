import { z } from "zod";
import { optionalText, requiredText } from "@/lib/shared/form-schemas";

const fields = {
  name: requiredText(80, "Enter the supplier's name."),
  contact: optionalText(200),
};

export const createSupplierSchema = z.strictObject(fields);
export const updateSupplierSchema = z.strictObject({ id: z.uuid(), ...fields });

export type CreateSupplierPayload = z.output<typeof createSupplierSchema>;
export type UpdateSupplierPayload = z.output<typeof updateSupplierSchema>;
