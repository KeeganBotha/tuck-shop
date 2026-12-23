import Link from "next/link";

// Every event links to the journal entry it posted (SPEC phase 6).
export function EntryLink({ entryId, label = "View entry" }: { entryId: string | null; label?: string }) {
  if (!entryId) return <span className="text-muted-foreground">No entry</span>;
  return (
    <Link href={`/admin/accounting/entries/${entryId}`} className="font-medium underline underline-offset-4">
      {label}
    </Link>
  );
}
