import Link from "next/link";
import { notFound } from "next/navigation";
import { ThemeToggle } from "@/components/ThemeToggle";
import { verifySession } from "@/lib/server/session";
import { AdminNav } from "./_components/AdminNav";

// The admin shell. A customer who types /admin gets the same 404 as any page
// that does not exist. This gate is UX only: every admin service asserts
// ADMIN for itself (SPEC Exception E1).
export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const scope = await verifySession();
  if (scope.role !== "ADMIN") notFound();

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-lg font-semibold tracking-tight text-foreground">Tuckshop admin</p>
        <div className="flex items-center gap-2">
          <Link
            href="/"
            className="flex h-9 items-center rounded-lg px-3 text-sm font-medium text-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            Back to shop
          </Link>
          <ThemeToggle />
        </div>
      </header>
      <AdminNav />
      <main className="flex min-w-0 flex-1 flex-col gap-4">{children}</main>
    </div>
  );
}
