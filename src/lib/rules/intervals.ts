/**
 * Pure interval helpers shared by timers, the timeline and the coin rules.
 * All instants are epoch milliseconds.
 */

export const MINUTE = 60_000;

export type Interval = { start: number; end: number };

export function minutesBetween(start: number, end: number): number {
  return Math.max(0, end - start) / MINUTE;
}

/** Clip an interval to a window; returns null when they do not overlap. */
export function clip(i: Interval, window: Interval): Interval | null {
  const start = Math.max(i.start, window.start);
  const end = Math.min(i.end, window.end);
  return end > start ? { start, end } : null;
}

/** Merge overlapping/touching intervals. */
export function union(intervals: Interval[]): Interval[] {
  const sorted = intervals.filter((i) => i.end > i.start).sort((a, b) => a.start - b.start);
  const out: Interval[] = [];
  for (const i of sorted) {
    const last = out[out.length - 1];
    if (last && i.start <= last.end) last.end = Math.max(last.end, i.end);
    else out.push({ ...i });
  }
  return out;
}

/** Minutes of `window` not covered by any of `covered`. */
export function uncoveredMinutes(window: Interval, covered: Interval[]): number {
  const clipped = covered.map((c) => clip(c, window)).filter((c): c is Interval => c !== null);
  const coveredMs = union(clipped).reduce((sum, c) => sum + (c.end - c.start), 0);
  return Math.max(0, window.end - window.start - coveredMs) / MINUTE;
}

export function overlaps(a: Interval, b: Interval): boolean {
  return a.start < b.end && b.start < a.end;
}

export type BreakSplit = { breakEnd: number; waste: Interval | null };

/**
 * A break may last up to `maxMinutes`; everything after that is WASTE.
 * (The first `breakFreeMinutes` and the grace period up to the max are both BREAK.)
 */
export function splitBreak(start: number, end: number, maxMinutes: number): BreakSplit {
  const limit = start + maxMinutes * MINUTE;
  if (end <= limit) return { breakEnd: end, waste: null };
  return { breakEnd: limit, waste: { start: limit, end } };
}
