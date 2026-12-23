import Link from "next/link";
import { ThemeToggle } from "@/components/ThemeToggle";
import { getAppAccess } from "../_data/access.service";
import { BottomNav } from "./_components/BottomNav";

// The customer shell: phone first. A slim header, the page, and the bottom
// nav. The main area is padded so the fixed nav never covers content.
export default async function CustomerLayout({ children }: LayoutProps<"/">) {
  const access = await getAppAccess(); // memoized session; one small read

  return (
    <div className="mx-auto flex w-full max-w-xl flex-1 flex-col">
      <header className="flex items-center justify-between gap-3 px-4 pt-4">
        <p className="text-lg font-semibold tracking-tight text-foreground">Tuckshop</p>
        <div className="flex items-center gap-2">
          {access.isAdmin && (
            <Link
              href="/admin"
              className="flex h-11 items-center rounded-lg px-3 text-sm font-medium text-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              Admin
            </Link>
          )}
          <ThemeToggle />
        </div>
      </header>
      {/* Arbitrary value: bottom nav height (3.5rem) plus the device's safe area. */}
      <main className="flex min-w-0 flex-1 flex-col gap-4 px-4 pt-4 pb-[calc(5rem+env(safe-area-inset-bottom))]">
        {children}
      </main>
      <BottomNav />
    </div>
  );
}
