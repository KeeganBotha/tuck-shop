"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { History, Store, UserRound } from "lucide-react";
import { cn } from "@/lib/utils";

const ITEMS = [
  { href: "/", label: "Shop", icon: Store },
  { href: "/history", label: "History", icon: History },
  { href: "/account", label: "Account", icon: UserRound },
] as const;

// Client leaf: needs usePathname to mark the current view. The current view
// is marked by weight and aria-current, never by colour alone.
export function BottomNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Main"
      // Arbitrary value: the iPhone home indicator's height is only known to the device (SPEC version facts).
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background pb-[env(safe-area-inset-bottom)]"
    >
      <ul className="mx-auto flex w-full max-w-xl">
        {ITEMS.map((item) => {
          const active =
            item.href === "/"
              ? pathname === "/"
              : pathname === item.href || pathname.startsWith(`${item.href}/`);
          const Icon = item.icon;
          return (
            <li key={item.href} className="flex-1">
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-14 flex-col items-center justify-center gap-0.5 text-xs outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  active ? "font-semibold text-foreground" : "text-muted-foreground",
                )}
              >
                <Icon aria-hidden="true" className="size-5" strokeWidth={active ? 2.5 : 2} />
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
