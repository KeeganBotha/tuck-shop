import { getCashEventFormData } from "../_data/money.service";
import { CashEventForm } from "./CashEventForm";

export async function CashEventFormSection() {
  const { suppliers, today } = await getCashEventFormData();
  return <CashEventForm suppliers={suppliers} today={today} />;
}
