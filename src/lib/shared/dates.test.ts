import { describe, expect, it } from "vitest";
import { fromIsoDate, monthBoundsOf, toIsoDate, todayInTimeZone } from "./dates";

describe("todayInTimeZone", () => {
  it("gives the Johannesburg date, not the UTC one, late at night", () => {
    const instant = new Date("2026-12-31T22:30:00.000Z"); // 00:30 on 1 Jan in SAST
    expect(todayInTimeZone("UTC", instant)).toBe("2026-12-31");
    expect(todayInTimeZone("Africa/Johannesburg", instant)).toBe("2027-01-01");
  });
});

describe("iso codecs", () => {
  it("round-trip through UTC midnight", () => {
    expect(toIsoDate(fromIsoDate("2026-02-28"))).toBe("2026-02-28");
    expect(fromIsoDate("2026-02-28").toISOString()).toBe("2026-02-28T00:00:00.000Z");
  });
});

describe("monthBoundsOf", () => {
  it("returns the calendar month, including leap Februaries and December", () => {
    expect(monthBoundsOf("2026-12-15")).toEqual({ startDate: "2026-12-01", endDate: "2026-12-31" });
    expect(monthBoundsOf("2028-02-10")).toEqual({ startDate: "2028-02-01", endDate: "2028-02-29" });
    expect(monthBoundsOf("2026-02-10")).toEqual({ startDate: "2026-02-01", endDate: "2026-02-28" });
  });
});
