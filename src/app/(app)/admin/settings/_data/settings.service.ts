import "server-only";
import { verifyAdmin } from "@/lib/server/session";
import { autocommit, withSerializableTx } from "@/lib/server/tx";
import { insertAuditEvent } from "@/app/(app)/admin/_data/audit.provider";
import { findSettings, saveSettings, type ShopSettingsDto } from "./settings.provider";
import type { SettingsPayload } from "./settings.schemas";

export async function getSettings(): Promise<ShopSettingsDto> {
  await verifyAdmin();
  return findSettings(autocommit());
}

export async function updateSettings(input: SettingsPayload): Promise<ShopSettingsDto> {
  const admin = await verifyAdmin();
  return withSerializableTx(async (tx) => {
    const before = await findSettings(tx);
    const after = await saveSettings(tx, input);
    // The audit row names which instructions changed, never their text.
    await insertAuditEvent(tx, {
      actorId: admin.userId,
      entity: "shop_settings",
      entityId: "settings",
      action: "SETTINGS_CHANGED",
      metadata: {
        eft: before.eftInstructions !== after.eftInstructions,
        cash: before.cashInstructions !== after.cashInstructions,
        zapper: before.zapperInstructions !== after.zapperInstructions,
      },
    });
    return after;
  });
}
