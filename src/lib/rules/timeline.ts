import { addDays, type DayKey } from "@/lib/time";
import { clip, MINUTE, splitBreak, type Interval } from "@/lib/rules/intervals";

export type Category = "WORK" | "BREAK" | "WASTE" | "SLEEP" | "LEISURE";
export type TimelineCategory = Category | "UNLOGGED" | "FUTURE";

export type TimelineEntry = { category: Category; start: number; end: number | null };
export type Segment = { category: TimelineCategory; start: number; end: number };

/**
 * Build the colored timeline of one day: entries clipped to the day, gaps before `now`
 * as UNLOGGED and the rest of the day as FUTURE. A running BREAK is shown as BREAK up to
 * `breakMaxMinutes` and WASTE after that, matching how it will be recorded.
 */
export function buildTimeline(input: {
  window: Interval;
  now: number;
  entries: TimelineEntry[];
  breakMaxMinutes: number;
}): Segment[] {
  const { window, now } = input;
  const pieces: Segment[] = [];
  for (const e of input.entries) {
    const end = e.end ?? now;
    if (e.end === null && e.category === "BREAK") {
      const split = splitBreak(e.start, end, input.breakMaxMinutes);
      pieces.push({ category: "BREAK", start: e.start, end: split.breakEnd });
      if (split.waste) pieces.push({ category: "WASTE", ...split.waste });
    } else {
      pieces.push({ category: e.category, start: e.start, end });
    }
  }
  const clipped = pieces
    .map((p) => {
      const c = clip(p, window);
      return c ? { ...p, ...c } : null;
    })
    .filter((p): p is Segment => p !== null)
    .sort((a, b) => a.start - b.start);

  const out: Segment[] = [];
  let cursor = window.start;
  const loggedUntil = Math.min(Math.max(now, window.start), window.end);
  for (const p of clipped) {
    const start = Math.max(p.start, cursor);
    if (start >= p.end) continue;
    if (start > cursor) pushGap(out, cursor, start, loggedUntil);
    out.push({ category: p.category, start, end: p.end });
    cursor = p.end;
  }
  if (cursor < window.end) pushGap(out, cursor, window.end, loggedUntil);
  return out;
}

function pushGap(out: Segment[], start: number, end: number, loggedUntil: number) {
  if (loggedUntil > start) out.push({ category: "UNLOGGED", start, end: Math.min(end, loggedUntil) });
  if (end > Math.max(start, loggedUntil)) out.push({ category: "FUTURE", start: Math.max(start, loggedUntil), end });
}

/** Minutes per category over a set of segments. */
export function totalsByCategory(segments: Segment[]): Record<TimelineCategory, number> {
  const totals: Record<TimelineCategory, number> = {
    WORK: 0,
    BREAK: 0,
    WASTE: 0,
    SLEEP: 0,
    LEISURE: 0,
    UNLOGGED: 0,
    FUTURE: 0,
  };
  for (const s of segments) totals[s.category] += (s.end - s.start) / MINUTE;
  return totals;
}

/**
 * Consecutive days with at least one qualifying focus session, ending today
 * (or yesterday, so the streak is not shown as broken before today's first session).
 */
export function computeStreak(activeDays: Set<DayKey>, today: DayKey): number {
  let day = activeDays.has(today) ? today : addDays(today, -1);
  let streak = 0;
  while (activeDays.has(day)) {
    streak++;
    day = addDays(day, -1);
  }
  return streak;
}
