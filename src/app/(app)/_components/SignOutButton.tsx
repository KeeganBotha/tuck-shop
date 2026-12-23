"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import { clearStoredCart } from "./cart-storage";

export function SignOutButton() {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  const signOut = async () => {
    setPending(true);
    clearStoredCart(); // SPEC rule 13
    await authClient.signOut();
    router.push("/sign-in");
    router.refresh();
  };

  return (
    <Button variant="outline" onClick={signOut} disabled={pending} className="h-11 px-4">
      {pending ? "Signing out…" : "Sign out"}
    </Button>
  );
}
