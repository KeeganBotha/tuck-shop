import { redirect } from "next/navigation";
import { z } from "zod";
import { getOptionalSession } from "@/lib/server/session";
import { GoogleSignInButton } from "./_components/GoogleSignInButton";

// `?error=` is set by Better Auth when a sign-in is refused (auth.ts). It is
// client input: anything outside the known codes reads as a generic failure.
const errorSchema = z
  .enum(["not_invited", "account_disabled", "email_not_verified"])
  .or(z.string().min(1).transform(() => "failed" as const))
  .optional()
  .catch(undefined);

const ERROR_COPY = {
  not_invited:
    "That Google account has not been invited to the tuckshop. Ask the shop owner to add your email address, then sign in again.",
  account_disabled:
    "Your tuckshop account has been disabled. Ask the shop owner to turn it back on.",
  email_not_verified:
    "Google has not verified that email address yet. Verify it with Google, then sign in again.",
  failed: "Sign-in did not finish. Try again.",
} as const;

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const params = await searchParams;
  const rawError = Array.isArray(params.error) ? params.error[0] : params.error;
  const error = errorSchema.parse(rawError);

  const session = await getOptionalSession();
  if (session) redirect("/");

  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-6 bg-background px-4">
      <div className="flex flex-col items-center gap-2 text-center">
        <h1 className="text-3xl font-semibold tracking-tight text-foreground">Tuckshop</h1>
        <p className="text-muted-foreground">The office fridge, on your account.</p>
      </div>
      {error && (
        <p role="alert" className="max-w-sm text-center text-sm text-destructive">
          {ERROR_COPY[error]}
        </p>
      )}
      <GoogleSignInButton />
      <p className="max-w-sm text-center text-sm text-muted-foreground">
        Invite only. Sign in with the Google account the shop owner added.
      </p>
    </main>
  );
}
