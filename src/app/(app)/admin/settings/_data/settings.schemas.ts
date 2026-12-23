import { z } from "zod";

const instructions = z.string().trim().max(1000, "Keep this under 1000 characters.");

export const settingsSchema = z.strictObject({
  eftInstructions: instructions,
  cashInstructions: instructions,
  zapperInstructions: instructions,
});

export type SettingsPayload = z.output<typeof settingsSchema>;
