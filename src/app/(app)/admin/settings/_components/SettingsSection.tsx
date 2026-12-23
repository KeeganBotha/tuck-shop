import { getSettings } from "../_data/settings.service";
import { SettingsForm } from "./SettingsForm";

export async function SettingsSection() {
  const settings = await getSettings();
  // Keyed on the saved text so the form shows what is stored after a save.
  return <SettingsForm key={JSON.stringify(settings)} settings={settings} />;
}
