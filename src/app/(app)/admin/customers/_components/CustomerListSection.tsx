import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { LoadMore } from "@/components/LoadMore";
import { MoneyText } from "@/components/MoneyText";
import { ResponsiveTable } from "@/components/ResponsiveTable";
import { getCustomersWithBalances } from "../_data/customers.service";
import { BalanceText } from "./BalanceText";

export async function CustomerListSection({ limit }: { limit: number }) {
  const { customers, total } = await getCustomersWithBalances(limit);

  return (
    <>
      <ResponsiveTable
        label="Customers"
        empty="No customers yet. Invite the first one above."
        columns={[
          { key: "name", header: "Customer" },
          { key: "balance", header: "Balance" },
          { key: "limit", header: "Tab limit", align: "right" },
          { key: "status", header: "Status" },
        ]}
        rows={customers.map((customer) => ({
          id: customer.id,
          cells: {
            name: (
              <div>
                <Link href={`/admin/customers/${customer.id}`} className="font-medium underline underline-offset-4">
                  {customer.displayName}
                </Link>
                <p className="text-xs break-all text-muted-foreground">{customer.email}</p>
              </div>
            ),
            balance: <BalanceText balanceCents={customer.balanceCents} />,
            limit: customer.creditLimitCents > 0 ? <MoneyText cents={customer.creditLimitCents} /> : "Prepaid only",
            status: (
              <div className="flex flex-wrap justify-end gap-1 md:justify-start">
                <Badge variant={customer.status === "ACTIVE" ? "secondary" : "outline"}>
                  {customer.status === "ACTIVE" ? "Active" : "Disabled"}
                </Badge>
                {!customer.hasSignedIn && <Badge variant="outline">Not signed in yet</Badge>}
              </div>
            ),
          },
        }))}
      />
      <LoadMore limit={limit} shownCount={customers.length} totalCount={total} />
    </>
  );
}
