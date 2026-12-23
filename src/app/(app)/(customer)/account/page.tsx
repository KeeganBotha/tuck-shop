import { Suspense } from "react";
import { Spinner } from "@/components/Spinner";
import { getSessionUser } from "@/lib/server/session";
import { SignOutButton } from "../../_components/SignOutButton";
import { BalanceChip } from "../_components/BalanceChip";

export default async function AccountPage() {
  const user = await getSessionUser(); // cheap: memoized session

  return (
    <>
      <h1 className="text-xl font-semibold tracking-tight text-foreground">Account</h1>
      <div>
        <p className="font-medium text-foreground">{user.name}</p>
        <p className="text-sm break-all text-muted-foreground">{user.email}</p>
      </div>
      <Suspense fallback={<Spinner />}>
        <BalanceChip />
      </Suspense>
      <div>
        <SignOutButton />
      </div>
    </>
  );
}
