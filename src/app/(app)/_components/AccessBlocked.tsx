import { SignOutButton } from "./SignOutButton";

// Shown instead of the app when a signed-in person's account was disabled
// after they signed in. Nothing behind it renders.
export function AccessBlocked() {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-4 bg-background px-4 text-center">
      <h1 className="text-xl font-semibold text-foreground">Your account is disabled</h1>
      <p className="max-w-sm text-muted-foreground">
        You can&apos;t use the tuckshop right now. Ask the shop owner to turn your account back on.
      </p>
      <SignOutButton />
    </main>
  );
}
