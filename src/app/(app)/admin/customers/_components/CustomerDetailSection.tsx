import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { MoneyText } from "@/components/MoneyText";
import { RecordPaymentForm } from "../../payments/_components/RecordPaymentForm";
import { RefundPrepaidForm } from "../../payments/_components/RefundPrepaidForm";
import { FormCard, PageHeader, Section } from "../../_components/PageHeader";
import { getCustomer } from "../_data/customers.service";
import { BalanceText } from "./BalanceText";
import { CreditLimitForm } from "./CreditLimitForm";
import { CustomerStatusButton } from "./CustomerStatusButton";

export async function CustomerDetailSection({ id }: { id: string }) {
  const found = await getCustomer(id);
  if (!found) notFound();
  const { customer, position } = found;

  const figures = [
    { label: "Balance", value: <BalanceText balanceCents={position.balanceCents} /> },
    { label: "Owes on the tab", value: <MoneyText cents={position.receivableCents} /> },
    { label: "Prepaid credit", value: <MoneyText cents={position.prepaidCents} /> },
    { label: "Can still spend", value: <MoneyText cents={position.buyingPowerCents} /> },
  ];

  return (
    <>
      <PageHeader
        back={{ href: "/admin/customers", label: "Customers" }}
        title={customer.displayName}
        description={<span className="break-all">{customer.email}</span>}
      />
      <div className="flex flex-wrap gap-2">
        <Badge variant={customer.status === "ACTIVE" ? "secondary" : "outline"}>
          {customer.status === "ACTIVE" ? "Active" : "Disabled"}
        </Badge>
        {!customer.hasSignedIn && <Badge variant="outline">Not signed in yet</Badge>}
      </div>
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {figures.map((figure) => (
          <div key={figure.label} className="rounded-lg border border-border bg-card px-4 py-3 text-card-foreground">
            <dt className="text-sm text-muted-foreground">{figure.label}</dt>
            <dd className="text-base font-semibold">{figure.value}</dd>
          </div>
        ))}
      </dl>
      <Section title="Record a payment">
        <FormCard>
          <RecordPaymentForm customerAccountId={customer.id} />
        </FormCard>
      </Section>
      <Section title="Tab limit">
        <FormCard>
          <CreditLimitForm customerAccountId={customer.id} currentRand={(customer.creditLimitCents / 100).toFixed(2)} />
        </FormCard>
      </Section>
      {position.prepaidCents > 0 && (
        <Section title="Pay out unused credit">
          <FormCard>
            <RefundPrepaidForm customerAccountId={customer.id} />
          </FormCard>
        </Section>
      )}
      <Section title="Access">
        <FormCard>
          <CustomerStatusButton customerAccountId={customer.id} name={customer.displayName} status={customer.status} />
        </FormCard>
      </Section>
    </>
  );
}
