import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "@/lib/settings/schema";
import { MINUTE, splitBreak, uncoveredMinutes, union } from "@/lib/rules/intervals";
import { minutesPerDay, resolveClockRange, validateManualEntry } from "@/lib/rules/manual";
import { buildTimeline, computeStreak, totalsByCategory } from "@/lib/rules/timeline";
import { instantAt } from "@/lib/rules/coins";

const T0 = Date.parse("2026-12-02T06:30:00Z"); // 10:00 Tehran
const at = (min: number) => T0 + min * MINUTE;

describe("break to waste conversion", () => {
  it("keeps breaks up to 15 minutes entirely as BREAK (incl. the 10-15 grace period)", () => {
    expect(splitBreak(at(0), at(10), 15)).toEqual({ breakEnd: at(10), waste: null });
    expect(splitBreak(at(0), at(15), 15)).toEqual({ breakEnd: at(15), waste: null });
  });

  it("records everything beyond 15 minutes as WASTE", () => {
    expect(splitBreak(at(0), at(40), 15)).toEqual({ breakEnd: at(15), waste: { start: at(15), end: at(40) } });
    expect(splitBreak(at(0), at(15) + 1, 15).waste).toEqual({ start: at(15), end: at(15) + 1 });
  });

  it("uses the configured maximum", () => {
    expect(splitBreak(at(0), at(25), 20)).toEqual({ breakEnd: at(20), waste: { start: at(20), end: at(25) } });
  });
});

describe("manual entry limits", () => {
  const rules = DEFAULT_SETTINGS;
  const now = at(0);
  const base = { now, rules, usedMinutesByDay: new Map<string, number>(), existing: [] };

  it("accepts an entry inside the last 2 hours", () => {
    expect(validateManualEntry({ ...base, interval: { start: at(-30), end: at(0) } })).toBeNull();
    expect(validateManualEntry({ ...base, interval: { start: at(-120), end: at(-80) } })).toBeNull();
  });

  it("rejects entries starting more than 2 hours ago", () => {
    expect(validateManualEntry({ ...base, interval: { start: at(-121), end: at(-100) } })).toEqual({
      code: "too_old",
      windowMinutes: 120,
    });
  });

  it("rejects future and empty ranges", () => {
    expect(validateManualEntry({ ...base, interval: { start: at(-10), end: at(5) } })).toEqual({ code: "in_future" });
    expect(validateManualEntry({ ...base, interval: { start: at(-10), end: at(-10) } })).toEqual({ code: "invalid_range" });
  });

  it("enforces 60 manual minutes per day", () => {
    const used = new Map([["2026-12-02", 45]]);
    expect(validateManualEntry({ ...base, usedMinutesByDay: used, interval: { start: at(-15), end: at(0) } })).toBeNull();
    expect(validateManualEntry({ ...base, usedMinutesByDay: used, interval: { start: at(-16), end: at(0) } })).toEqual({
      code: "daily_limit",
      day: "2026-12-02",
      remainingMinutes: 15,
    });
    expect(validateManualEntry({ ...base, interval: { start: at(-61), end: at(0) } })).toMatchObject({ code: "daily_limit" });
  });

  it("counts minutes per Tehran day when an entry crosses midnight", () => {
    const midnight = instantAt("2026-12-03", "00:00");
    const interval = { start: midnight - 40 * MINUTE, end: midnight + 30 * MINUTE };
    expect(minutesPerDay(interval)).toEqual(
      new Map([
        ["2026-12-02", 40],
        ["2026-12-03", 30],
      ]),
    );
    // 70 minutes total, but no single day exceeds 60.
    expect(validateManualEntry({ ...base, now: interval.end, interval })).toBeNull();
  });

  it("rejects overlaps with existing entries", () => {
    expect(
      validateManualEntry({ ...base, existing: [{ start: at(-20), end: at(-5) }], interval: { start: at(-30), end: at(-10) } }),
    ).toEqual({ code: "overlap" });
    // Touching is fine.
    expect(
      validateManualEntry({ ...base, existing: [{ start: at(-10), end: at(0) }], interval: { start: at(-30), end: at(-10) } }),
    ).toBeNull();
  });

  it("follows configured limits", () => {
    const custom = { ...rules, manualWindowMinutes: 60, manualMaxMinutesPerDay: 20 };
    expect(validateManualEntry({ ...base, rules: custom, interval: { start: at(-61), end: at(-50) } })).toMatchObject({
      code: "too_old",
    });
    expect(validateManualEntry({ ...base, rules: custom, interval: { start: at(-21), end: at(0) } })).toMatchObject({
      code: "daily_limit",
    });
  });

  it("resolves typed clock times to the most recent past range", () => {
    const now = instantAt("2026-12-03", "00:20");
    expect(resolveClockRange("23:40", "00:15", now)).toEqual({
      start: instantAt("2026-12-02", "23:40"),
      end: instantAt("2026-12-03", "00:15"),
    });
    // An end time later than now refers to yesterday.
    expect(resolveClockRange("09:00", "09:30", instantAt("2026-12-03", "08:00")).end).toBe(instantAt("2026-12-02", "09:30"));
  });
});

describe("intervals", () => {
  it("merges overlapping intervals and measures uncovered time", () => {
    expect(union([{ start: 0, end: 10 }, { start: 5, end: 20 }, { start: 30, end: 40 }])).toEqual([
      { start: 0, end: 20 },
      { start: 30, end: 40 },
    ]);
    const window = { start: at(0), end: at(60) };
    expect(uncoveredMinutes(window, [{ start: at(-10), end: at(20) }, { start: at(10), end: at(30) }, { start: at(50), end: at(90) }])).toBe(20);
  });
});

describe("timeline", () => {
  const window = { start: instantAt("2026-12-02", "00:00"), end: instantAt("2026-12-03", "00:00") };
  const t = (hhmm: string) => instantAt("2026-12-02", hhmm);

  it("fills gaps before now as UNLOGGED and after now as FUTURE", () => {
    const segs = buildTimeline({
      window,
      now: t("10:00"),
      breakMaxMinutes: 15,
      entries: [
        { category: "SLEEP", start: t("00:00") - 60 * MINUTE, end: t("07:00") },
        { category: "WORK", start: t("08:00"), end: t("08:50") },
      ],
    });
    expect(segs.map((s) => s.category)).toEqual(["SLEEP", "UNLOGGED", "WORK", "UNLOGGED", "FUTURE"]);
    expect(segs[0].start).toBe(window.start);
    const totals = totalsByCategory(segs);
    expect(totals.SLEEP).toBe(420);
    expect(totals.UNLOGGED).toBe(60 + 70);
    expect(totals.FUTURE).toBe(14 * 60);
  });

  it("shows a running break beyond the maximum as WASTE", () => {
    const segs = buildTimeline({
      window,
      now: t("09:30"),
      breakMaxMinutes: 15,
      entries: [{ category: "BREAK", start: t("09:00"), end: null }],
    });
    expect(segs.filter((s) => s.category !== "UNLOGGED" && s.category !== "FUTURE")).toEqual([
      { category: "BREAK", start: t("09:00"), end: t("09:15") },
      { category: "WASTE", start: t("09:15"), end: t("09:30") },
    ]);
  });
});

describe("streak", () => {
  const days = new Set(["2026-11-29", "2026-11-30", "2026-12-01"]);

  it("counts consecutive days ending yesterday when today has no session yet", () => {
    expect(computeStreak(days, "2026-12-02")).toBe(3);
  });

  it("includes today once it has a session", () => {
    expect(computeStreak(new Set([...days, "2026-12-02"]), "2026-12-02")).toBe(4);
  });

  it("is zero after a missed day", () => {
    expect(computeStreak(days, "2026-12-03")).toBe(0);
  });
});
