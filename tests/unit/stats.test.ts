import { describe, expect, it } from "vitest";
import { instantAt } from "@/lib/rules/coins";
import {
  addPiece,
  axisToClock,
  buildCoinSeries,
  buildDailyHours,
  buildHeatmap,
  clockAxisValue,
  daysInRange,
  heatLevel,
  jalaliMonthRange,
  jalaliYearRange,
  mainSleepsByWakeDay,
  percentChange,
  rangeLength,
  resolveStatsRange,
  runningPieces,
  sessionsByDay,
  sleepAxisValue,
  summarizePeriod,
  weekComparisonRanges,
  weekdayIndex,
  type MinutesByDay,
} from "@/lib/rules/stats";
import { addDays } from "@/lib/time";

const MIN = 60_000;

describe("ranges", () => {
  // 2025-03-26 is Wednesday 6 Farvardin 1404.
  const today = "2025-03-26";

  it("week runs Saturday to Friday and moves by offset", () => {
    expect(resolveStatsRange({ kind: "week", today })).toMatchObject({ from: "2025-03-22", to: "2025-03-28" });
    expect(resolveStatsRange({ kind: "week", offset: "-1", today })).toMatchObject({ from: "2025-03-15", to: "2025-03-21" });
    expect(weekdayIndex("2025-03-22")).toBe(0);
    expect(weekdayIndex("2025-03-28")).toBe(6);
  });

  it("future offsets are clamped to the current period", () => {
    expect(resolveStatsRange({ kind: "week", offset: "3", today })).toMatchObject({ offset: 0, from: "2025-03-22" });
    expect(resolveStatsRange({ kind: "week", offset: "abc", today })).toMatchObject({ offset: 0 });
  });

  it("month follows Jalali month lengths, including a leap Esfand", () => {
    expect(resolveStatsRange({ kind: "month", today })).toMatchObject({ from: "2025-03-21", to: "2025-04-20" });
    // Esfand 1403 has 30 days (leap year).
    const esfand = resolveStatsRange({ kind: "month", offset: "-1", today });
    expect(esfand).toMatchObject({ from: "2025-02-19", to: "2025-03-20" });
    expect(rangeLength(esfand)).toBe(30);
    // Mehr has 30 days.
    expect(rangeLength(jalaliMonthRange(1404, 7))).toBe(30);
  });

  it("custom parses Jalali input, swaps reversed bounds and caps the length", () => {
    expect(resolveStatsRange({ kind: "custom", from: "۱۴۰۴/۰۱/۱۰", to: "1404/01/01", today })).toMatchObject({
      from: "2025-03-21",
      to: "2025-03-30",
    });
    const long = resolveStatsRange({ kind: "custom", from: "1400/01/01", to: "1404/01/01", today });
    expect(long.to).toBe("2025-03-21");
    expect(rangeLength(long)).toBe(366);
    expect(resolveStatsRange({ kind: "custom", from: "nonsense", today })).toMatchObject({ from: addDays(today, -29), to: today });
  });

  it("compares this week so far with the same weekdays last week", () => {
    expect(weekComparisonRanges(today)).toEqual({
      thisWeek: { from: "2025-03-22", to: "2025-03-26" },
      lastWeek: { from: "2025-03-15", to: "2025-03-19" },
    });
  });

  it("lists days inclusively", () => {
    expect(daysInRange({ from: "2025-03-30", to: "2025-04-02" })).toEqual(["2025-03-30", "2025-03-31", "2025-04-01", "2025-04-02"]);
  });
});

describe("hours per day", () => {
  const d1 = "2025-05-10";
  const d2 = "2025-05-11";

  it("splits a piece at Tehran midnight", () => {
    const m: MinutesByDay = new Map();
    addPiece(m, { category: "SLEEP", start: instantAt(d1, "23:15"), end: instantAt(d2, "06:45") });
    expect(m.get(d1)).toEqual({ SLEEP: 45 });
    expect(m.get(d2)).toEqual({ SLEEP: 405 });
  });

  it("counts unlogged time only up to now and leaves future days empty", () => {
    const m: MinutesByDay = new Map([[d1, { WORK: 120, SLEEP: 480 }]]);
    const now = instantAt(d2, "06:00");
    const [a, b, c] = buildDailyHours({ days: [d1, d2, addDays(d2, 1)], logged: m, now });
    expect(a.minutes.UNLOGGED).toBe(1440 - 600);
    expect(b.minutes.UNLOGGED).toBe(360);
    expect(b.future).toBe(false);
    expect(c).toMatchObject({ future: true });
    expect(c.minutes.UNLOGGED).toBe(0);
  });

  it("records a running focus session as WORK, then break, then waste", () => {
    const start = instantAt(d1, "10:00");
    const pieces = runningPieces({ category: "WORK", startedAt: start, plannedEnd: start + 50 * MIN }, start + 80 * MIN, 15);
    expect(pieces.map((p) => [p.category, (p.end - p.start) / MIN])).toEqual([
      ["WORK", 50],
      ["BREAK", 15],
      ["WASTE", 15],
    ]);
  });

  it("records a running break beyond the maximum as waste", () => {
    const start = instantAt(d1, "10:00");
    expect(runningPieces({ category: "BREAK", startedAt: start, plannedEnd: null }, start + 10 * MIN, 15)).toHaveLength(1);
    const pieces = runningPieces({ category: "BREAK", startedAt: start, plannedEnd: null }, start + 20 * MIN, 15);
    expect(pieces.map((p) => p.category)).toEqual(["BREAK", "WASTE"]);
  });
});

describe("heatmap", () => {
  it("buckets work hours into levels", () => {
    expect([0, 1, 119, 120, 239, 240, 359, 360, 900].map(heatLevel)).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 4]);
  });

  it("lays out the Jalali year in Saturday-first weeks", () => {
    // 1 Farvardin 1404 is a Friday; 1403 was a leap year so 1404 has 365 days.
    const range = jalaliYearRange(1404);
    expect(range).toEqual({ from: "2025-03-21", to: "2026-03-20" });
    const h = buildHeatmap({
      year: 1404,
      workMinutes: new Map([
        ["2025-03-21", 30],
        ["2025-03-22", 400],
      ]),
      today: "2025-03-25",
    });
    expect(h.weeks[0].slice(0, 6)).toEqual([null, null, null, null, null, null]);
    expect(h.weeks[0][6]).toMatchObject({ day: "2025-03-21", level: 1 });
    expect(h.weeks[1][0]).toMatchObject({ day: "2025-03-22", level: 4 });
    expect(h.weeks.every((w) => w.length === 7)).toBe(true);
    expect(h.weeks.flat().filter((c) => c !== null)).toHaveLength(365);
    expect(h.months).toHaveLength(12);
    expect(h.months[0]).toEqual({ month: 1, week: 0 });
    expect(h.months[1]).toEqual({ month: 2, week: 5 });
    expect(h.totalMinutes).toBe(430);
    expect(h.activeDays).toBe(2);
    expect(h.best).toEqual({ day: "2025-03-22", minutes: 400 });
    expect(h.weeks[1][4]).toMatchObject({ day: "2025-03-26", future: true, level: 0 });
  });

  it("covers 366 days in a leap Jalali year", () => {
    const h = buildHeatmap({ year: 1403, workMinutes: new Map(), today: "2030-01-01" });
    expect(h.weeks.flat().filter((c) => c !== null)).toHaveLength(366);
  });
});

describe("sleep", () => {
  const wakeDay = "2025-05-11";

  it("maps bedtimes around midnight and wake times onto one axis", () => {
    expect(clockAxisValue("23:30")).toBe(330);
    expect(clockAxisValue("00:30")).toBe(390);
    expect(clockAxisValue("07:00")).toBe(780);
    expect(sleepAxisValue(instantAt(addDays(wakeDay, -1), "23:30"), wakeDay)).toBe(330);
    expect(sleepAxisValue(instantAt(wakeDay, "00:30"), wakeDay)).toBe(390);
    expect(sleepAxisValue(instantAt(wakeDay, "07:15"), wakeDay)).toBe(795);
    expect(axisToClock(330)).toBe("23:30");
    expect(axisToClock(795)).toBe("07:15");
  });

  it("picks the longest sleep ending on each day and ignores naps", () => {
    const night = { start: instantAt("2025-05-10", "23:40"), end: instantAt(wakeDay, "07:10") };
    const nap = { start: instantAt(wakeDay, "14:00"), end: instantAt(wakeDay, "15:00") };
    const m = mainSleepsByWakeDay([nap, night], () => 180);
    expect(m.get(wakeDay)).toEqual(night);
    expect(mainSleepsByWakeDay([nap], () => 180).size).toBe(0);
  });
});

describe("sessions, coins and summaries", () => {
  it("counts qualifying sessions by start day with the day's minimum", () => {
    const d = "2025-05-10";
    const rows = [
      { start: instantAt(d, "08:00"), end: instantAt(d, "08:50"), noSocialMedia: true },
      { start: instantAt(d, "09:00"), end: instantAt(d, "09:24"), noSocialMedia: true },
      // Started before midnight: belongs to the first day.
      { start: instantAt(d, "23:45"), end: instantAt(addDays(d, 1), "00:35"), noSocialMedia: false },
    ];
    expect(sessionsByDay(rows, [d, addDays(d, 1)], () => 25)).toEqual([
      { day: d, sessions: 2, noSocialMedia: 1 },
      { day: addDays(d, 1), sessions: 0, noSocialMedia: 0 },
    ]);
  });

  it("builds a running balance and stops at today", () => {
    const series = buildCoinSeries({
      days: ["2025-05-10", "2025-05-11", "2025-05-12"],
      totals: new Map([
        ["2025-05-10", { earned: 12, spent: 2 }],
        ["2025-05-11", { earned: 0, spent: 15.5 }],
      ]),
      openingBalance: 100,
      today: "2025-05-11",
    });
    expect(series.map((p) => p.balance)).toEqual([110, 94.5, null]);
  });

  it("summarizes a period", () => {
    const hours = buildDailyHours({
      days: ["2025-05-10"],
      logged: new Map([["2025-05-10", { WORK: 200, WASTE: 30 }]]),
      now: instantAt("2025-05-12", "00:00"),
    });
    const s = summarizePeriod({ hours, coins: new Map([["2025-05-10", { earned: 20, spent: 5 }]]), wakeValues: [780, 810] });
    expect(s).toEqual({ workMinutes: 200, wasteMinutes: 30, earned: 20, spent: 5, avgWake: 795 });
    expect(summarizePeriod({ hours, coins: new Map(), wakeValues: [] }).avgWake).toBeNull();
    expect(percentChange(15, 10)).toBe(50);
    expect(percentChange(5, 0)).toBeNull();
  });
});
