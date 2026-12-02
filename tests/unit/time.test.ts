import { describe, expect, it } from "vitest";
import {
  addDays,
  dayKeyOf,
  dayKeyToDbDate,
  dayLockedAt,
  dbDateToDayKey,
  endOfDay,
  formatJalali,
  formatJalaliDay,
  isDayLocked,
  startOfDay,
  weekStart,
} from "@/lib/time";

describe("Tehran day boundaries", () => {
  it("maps instants to the Tehran calendar day", () => {
    // 20:29 UTC = 23:59 Tehran (UTC+03:30), 20:30 UTC = 00:00 next day.
    expect(dayKeyOf(new Date("2026-12-01T20:29:59Z"))).toBe("2026-12-01");
    expect(dayKeyOf(new Date("2026-12-01T20:30:00Z"))).toBe("2026-12-02");
  });

  it("computes start and exclusive end of a day", () => {
    expect(startOfDay("2026-12-02").toISOString()).toBe("2026-12-01T20:30:00.000Z");
    expect(endOfDay("2026-12-02").toISOString()).toBe("2026-12-02T20:30:00.000Z");
  });

  it("adds days across month and year boundaries", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("round-trips DATE columns", () => {
    expect(dbDateToDayKey(dayKeyToDbDate("2026-03-21"))).toBe("2026-03-21");
  });

  it("rejects malformed day keys", () => {
    expect(() => startOfDay("2026-1-2")).toThrow();
  });
});

describe("day lock", () => {
  it("locks a day 24 hours after it ends", () => {
    const lockAt = dayLockedAt("2026-12-01", 24);
    expect(lockAt.toISOString()).toBe("2026-12-02T20:30:00.000Z");
    expect(isDayLocked("2026-12-01", 24, new Date(lockAt.getTime() - 1))).toBe(false);
    expect(isDayLocked("2026-12-01", 24, lockAt)).toBe(true);
  });
});

describe("Jalali calendar", () => {
  it("formats dates in Jalali with Persian digits", () => {
    expect(formatJalaliDay("2026-12-02", "yyyy/MM/dd")).toBe("۱۴۰۵/۰۹/۱۱");
    expect(formatJalaliDay("2026-03-21", "d MMMM yyyy")).toBe("۱ فروردین ۱۴۰۵");
  });

  it("uses Tehran time when formatting instants", () => {
    expect(formatJalali(new Date("2026-12-01T21:00:00Z"), "HH:mm")).toBe("۰۰:۳۰");
  });

  it("starts weeks on Saturday", () => {
    // 2026-12-02 is a Wednesday; the week started on Saturday 2026-11-28.
    expect(weekStart("2026-12-02")).toBe("2026-11-28");
    expect(weekStart("2026-11-28")).toBe("2026-11-28");
    expect(weekStart("2026-12-04")).toBe("2026-11-28"); // Friday
    expect(weekStart("2026-12-05")).toBe("2026-12-05"); // Saturday
  });
});
