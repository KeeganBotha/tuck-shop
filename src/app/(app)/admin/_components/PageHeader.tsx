import Link from "next/link";
import type { ReactNode } from "react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Action = { href: string; label: string; primary?: boolean };

export function PageHeader({ title, description, actions = [], back }: { title: string; description?: ReactNode; actions?: Action[]; back?: { href: string; label: string } }) {
  return (
    <div className="flex flex-col gap-3">
      {back && (
        <Link href={back.href} className="text-sm text-muted-foreground underline underline-offset-4">
          ← {back.label}
        </Link>
      )}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-foreground">{title}</h1>
          {description && <p className="mt-1 max-w-prose text-sm text-muted-foreground">{description}</p>}
        </div>
        {actions.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {actions.map((action) => (
              <Link
                key={action.href}
                href={action.href}
                className={cn(buttonVariants({ variant: action.primary ? "default" : "outline" }), "h-10 px-4")}
              >
                {action.label}
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-base font-semibold text-foreground">{title}</h2>
      {children}
    </section>
  );
}

export function FormCard({ children }: { children: ReactNode }) {
  return <div className="rounded-lg border border-border bg-card p-4 text-card-foreground">{children}</div>;
}
