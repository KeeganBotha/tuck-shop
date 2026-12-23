import "server-only";
import { format } from "date-fns";
import { config } from "./config";
import { todayInTimeZone, type IsoDate } from "@/lib/shared/dates";

export {
  fromIsoDate,
  monthBoundsOf,
  toIsoDate,
  type IsoDate,
} from "@/lib/shared/dates";

/**
 * Today's calendar day in APP_TIMEZONE (SPEC rule 9). Never use `new Date()`
 * for "today" anywhere else — at 10pm local the server's UTC date may
 * already be tomorrow. Every effective date defaults to this.
 */
export function todayInAppTz(now: Date = new Date()): IsoDate {
  return todayInTimeZone(config.APP_TIMEZONE, now);
}

/**
 * Presentation only: "Saturday, 6 September 2026". Parses the IsoDate as a
 * local-midnight Date so date-fns's `format` can't shift the day.
 */
export function formatLongDate(iso: IsoDate): string {
  return format(new Date(`${iso}T00:00:00`), "EEEE, d MMMM yyyy");
}

/** Presentation only: "Sat, 6 Sep 2026" for list rows. */
export function formatShortDate(iso: IsoDate): string {
  return format(new Date(`${iso}T00:00:00`), "EEE, d MMM yyyy");
}
