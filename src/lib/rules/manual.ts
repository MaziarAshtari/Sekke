import type { Settings } from "@/lib/settings/schema";
import { addDays, dayKeyOf, endOfDay, startOfDay, type DayKey } from "@/lib/time";
import { MINUTE, overlaps, type Interval } from "@/lib/rules/intervals";
import { instantAt } from "@/lib/rules/coins";

export type ManualRules = Pick<Settings, "manualWindowMinutes" | "manualMaxMinutesPerDay" | "dayLockHours">;

export type ManualError =
  | { code: "invalid_range" }
  | { code: "in_future" }
  | { code: "too_old"; windowMinutes: number }
  | { code: "daily_limit"; day: DayKey; remainingMinutes: number }
  | { code: "overlap" };

/** Split an interval into whole-minute amounts per Tehran day. */
export function minutesPerDay(i: Interval): Map<DayKey, number> {
  const out = new Map<DayKey, number>();
  let cursor = i.start;
  while (cursor < i.end) {
    const day = dayKeyOf(cursor);
    const dayEnd = endOfDay(day).getTime();
    const end = Math.min(i.end, dayEnd);
    out.set(day, (out.get(day) ?? 0) + (end - cursor) / MINUTE);
    cursor = end;
  }
  return out;
}

/**
 * Validate a manual (non-timer) entry:
 * - it must lie entirely within the last `manualWindowMinutes`
 * - manual minutes per Tehran day (existing + new) must not exceed `manualMaxMinutesPerDay`
 * - it must not overlap any existing entry (including a running timer)
 */
export function validateManualEntry(input: {
  interval: Interval;
  now: number;
  rules: ManualRules;
  /** Manual minutes already recorded per Tehran day. */
  usedMinutesByDay: Map<DayKey, number>;
  existing: Interval[];
}): ManualError | null {
  const { interval: i, now, rules } = input;
  if (!(i.end > i.start)) return { code: "invalid_range" };
  // One minute of tolerance for "until now" entries submitted a moment later.
  if (i.end > now + MINUTE) return { code: "in_future" };
  if (i.start < now - rules.manualWindowMinutes * MINUTE) {
    return { code: "too_old", windowMinutes: rules.manualWindowMinutes };
  }
  for (const [day, minutes] of minutesPerDay(i)) {
    const used = input.usedMinutesByDay.get(day) ?? 0;
    if (used + minutes > rules.manualMaxMinutesPerDay + 1e-9) {
      return { code: "daily_limit", day, remainingMinutes: Math.max(0, Math.floor(rules.manualMaxMinutesPerDay - used)) };
    }
  }
  if (input.existing.some((e) => overlaps(e, i))) return { code: "overlap" };
  return null;
}

/**
 * Resolve "HH:mm" clock times (Tehran) typed by the user into instants:
 * the end is the latest such time not after now, the start the latest such time before the end.
 */
export function resolveClockRange(startHHmm: string, endHHmm: string, now: number): Interval {
  const today = dayKeyOf(now);
  let end = instantAt(today, endHHmm);
  // Allow "now" rounded up to the current minute.
  if (end > now + MINUTE) end = instantAt(addDays(today, -1), endHHmm);
  const endDay = dayKeyOf(end);
  let start = instantAt(endDay, startHHmm);
  if (start >= end) start = instantAt(addDays(endDay, -1), startHHmm);
  return { start, end };
}

/** Whole-day helper used by services: the [start, end) window of a Tehran day. */
export function dayWindow(day: DayKey): Interval {
  return { start: startOfDay(day).getTime(), end: endOfDay(day).getTime() };
}
