import { z } from "zod";
import { requiredText } from "@/lib/shared/form-schemas";

export const reverseEntrySchema = z.strictObject({
  entryId: z.uuid(),
  reason: requiredText(300, "Say why this entry is being reversed."),
});

export type ReverseEntryPayload = z.output<typeof reverseEntrySchema>;
