import "server-only";
import { clientOf } from "@/lib/server/db";
import type { Tx } from "@/lib/server/tx";

// The one ShopSettings row (id "settings", seeded). Payment instructions the
// owner writes and signed-in customers read; never banking credentials
// beyond what a customer needs to pay (SPEC rule 15).

export type ShopSettingsDto = { eftInstructions: string; cashInstructions: string; zapperInstructions: string };

const select = { eftInstructions: true, cashInstructions: true, zapperInstructions: true } as const;
const EMPTY: ShopSettingsDto = { eftInstructions: "", cashInstructions: "", zapperInstructions: "" };

export async function findSettings(tx: Tx): Promise<ShopSettingsDto> {
  return (await clientOf(tx).shopSettings.findUnique({ where: { id: "settings" }, select })) ?? EMPTY;
}

export async function saveSettings(tx: Tx, data: ShopSettingsDto): Promise<ShopSettingsDto> {
  const fields = {
    eftInstructions: data.eftInstructions,
    cashInstructions: data.cashInstructions,
    zapperInstructions: data.zapperInstructions,
  };
  return clientOf(tx).shopSettings.upsert({ where: { id: "settings" }, create: { id: "settings", ...fields }, update: fields, select });
}
