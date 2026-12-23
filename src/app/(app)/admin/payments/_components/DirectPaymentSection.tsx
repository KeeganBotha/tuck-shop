import { getCustomersWithBalances } from "../../customers/_data/customers.service";
import { RecordPaymentForm } from "./RecordPaymentForm";

export async function DirectPaymentSection() {
  const { customers } = await getCustomersWithBalances(200);
  if (customers.length === 0) {
    return <p className="text-sm text-muted-foreground">Invite a customer before recording a payment.</p>;
  }
  return <RecordPaymentForm customers={customers.map(({ id, displayName }) => ({ id, displayName }))} />;
}
