// Calendar-date helpers with no server dependency (the seed and tests use
// them too). Server code goes through src/lib/server/dates.ts, which binds
// these to APP_TIMEZONE (SPEC rule 9).

/** A calendar day as "YYYY-MM-DD". The only shape a date takes above the provider. */
export type IsoDate = string;

export const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

/** The calendar day of an instant in the given IANA zone. */
export function todayInTimeZone(timeZone: string, now: Date = new Date()): IsoDate {
  const parts = formatterFor(timeZone).formatToParts(now);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Provider-side codec: a `@db.Date` column comes back as UTC midnight. */
export function toIsoDate(date: Date): IsoDate {
  return date.toISOString().slice(0, 10);
}

/** Provider-side codec: an IsoDate becomes the UTC-midnight Date Prisma stores. */
export function fromIsoDate(iso: IsoDate): Date {
  return new Date(`${iso}T00:00:00.000Z`);
}

/** First and last day of the calendar month containing `iso` (periods are months). */
export function monthBoundsOf(iso: IsoDate): { startDate: IsoDate; endDate: IsoDate } {
  const [year, month] = iso.split("-").map(Number);
  const start = new Date(Date.UTC(year, month - 1, 1));
  const end = new Date(Date.UTC(year, month, 0)); // day 0 of next month = last day
  return { startDate: toIsoDate(start), endDate: toIsoDate(end) };
}
