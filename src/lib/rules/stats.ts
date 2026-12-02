/**
 * Pure helpers for the statistics page: date ranges, per-day category totals, the yearly
 * heatmap layout, sleep chart values and week-over-week summaries.
 * The database does the heavy aggregation (see src/server/stats.ts); these functions shape
 * its results and are unit-tested without a database.
 */
import { addJalaliMonths, jalaliMonthOf, jalaliParts, jalaliToDayKey, parseJalaliInput } from "@/lib/jalali";
import { MINUTE, splitBreak, type Interval } from "@/lib/rules/intervals";
import { dayWindow, minutesPerDay } from "@/lib/rules/manual";
import { parseHHmm } from "@/lib/rules/coins";
import type { Category } from "@/lib/rules/timeline";
import { addDays, dayKeyOf, startOfDay, weekStart, type DayKey } from "@/lib/time";

export const STAT_CATEGORIES = ["WORK", "BREAK", "WASTE", "SLEEP", "LEISURE", "UNLOGGED"] as const;
export type StatCategory = (typeof STAT_CATEGORIES)[number];

/** Longest custom range (one leap year). */
export const MAX_RANGE_DAYS = 366;

// ---------------------------------------------------------------------------
// Ranges
// ---------------------------------------------------------------------------

export type RangeKind = "week" | "month" | "custom";
export type DayRange = { from: DayKey; to: DayKey };
export type StatsRange = DayRange & { kind: RangeKind; offset: number };

/** Inclusive list of day keys from `from` to `to`. */
export function daysInRange({ from, to }: DayRange): DayKey[] {
  const out: DayKey[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

export function rangeLength(r: DayRange): number {
  return Math.round((Date.parse(`${r.to}T00:00:00Z`) - Date.parse(`${r.from}T00:00:00Z`)) / 86_400_000) + 1;
}

/** First and last day of a Jalali month. */
export function jalaliMonthRange(year: number, month: number): DayRange {
  const next = addJalaliMonths({ year, month }, 1);
  return {
    from: jalaliToDayKey(year, month, 1)!,
    to: addDays(jalaliToDayKey(next.year, next.month, 1)!, -1),
  };
}

/**
 * Resolve the range switch from URL parameters:
 * - week: the Jalali week (Saturday to Friday) `offset` weeks before the current one
 * - month: the Jalali month `offset` months before the current one
 * - custom: Jalali `from`/`to` (swapped if reversed, at most MAX_RANGE_DAYS ending at `to`);
 *   invalid input falls back to the last 30 days
 * Offsets are clamped to the past (<= 0).
 */
export function resolveStatsRange(input: {
  kind?: string | null;
  offset?: string | null;
  from?: string | null;
  to?: string | null;
  today: DayKey;
}): StatsRange {
  const { today } = input;
  const kind: RangeKind = input.kind === "month" || input.kind === "custom" ? input.kind : "week";
  const rawOffset = Number.parseInt(input.offset ?? "0", 10);
  const offset = Number.isFinite(rawOffset) ? Math.max(-1200, Math.min(0, rawOffset)) : 0;

  if (kind === "week") {
    const from = addDays(weekStart(today), 7 * offset);
    return { kind, offset, from, to: addDays(from, 6) };
  }
  if (kind === "month") {
    const m = addJalaliMonths(jalaliMonthOf(today), offset);
    return { kind, offset, ...jalaliMonthRange(m.year, m.month) };
  }
  let from = input.from ? parseJalaliInput(input.from) : null;
  let to = input.to ? parseJalaliInput(input.to) : null;
  if (!from || !to) {
    to = today;
    from = addDays(today, -29);
  }
  if (from > to) [from, to] = [to, from];
  if (rangeLength({ from, to }) > MAX_RANGE_DAYS) from = addDays(to, -(MAX_RANGE_DAYS - 1));
  return { kind, offset: 0, from, to };
}

/** This week so far (Saturday to today) and the same weekdays of the previous week. */
export function weekComparisonRanges(today: DayKey): { thisWeek: DayRange; lastWeek: DayRange } {
  const from = weekStart(today);
  return {
    thisWeek: { from, to: today },
    lastWeek: { from: addDays(from, -7), to: addDays(today, -7) },
  };
}

// ---------------------------------------------------------------------------
// Hours per category per day
// ---------------------------------------------------------------------------

export type MinutesByDay = Map<DayKey, Partial<Record<Category, number>>>;
export type Piece = { category: Category } & Interval;

/** Add a time span to per-day totals, splitting it at Tehran midnights. */
export function addPiece(target: MinutesByDay, piece: Piece) {
  for (const [day, minutes] of minutesPerDay(piece)) {
    const row = target.get(day) ?? {};
    row[piece.category] = (row[piece.category] ?? 0) + minutes;
    target.set(day, row);
  }
}

export type RunningEntry = { category: Category; startedAt: number; plannedEnd: number | null };

/**
 * How the running timer will be recorded, up to `now`:
 * - a focus session counts as WORK up to its planned end; any time after that becomes the
 *   automatic break (BREAK up to `breakMaxMinutes`, then WASTE), as finishFocus records it
 * - a break is BREAK up to `breakMaxMinutes`, WASTE after that
 * - anything else counts until now
 */
export function runningPieces(e: RunningEntry, now: number, breakMaxMinutes: number): Piece[] {
  const out: Piece[] = [];
  const push = (category: Category, start: number, end: number) => {
    if (end > start) out.push({ category, start, end });
  };
  const breakFrom = (start: number) => {
    const split = splitBreak(start, Math.max(start, now), breakMaxMinutes);
    push("BREAK", start, split.breakEnd);
    if (split.waste) push("WASTE", split.waste.start, split.waste.end);
  };
  if (e.category === "WORK") {
    const workEnd = e.plannedEnd === null ? now : Math.min(now, e.plannedEnd);
    push("WORK", e.startedAt, workEnd);
    if (e.plannedEnd !== null && now > e.plannedEnd) breakFrom(e.plannedEnd);
  } else if (e.category === "BREAK") {
    breakFrom(e.startedAt);
  } else {
    push(e.category, e.startedAt, now);
  }
  return out;
}

export type DailyHours = {
  day: DayKey;
  /** The day has not started yet. */
  future: boolean;
  /** Minutes per category; UNLOGGED is the elapsed part of the day that no entry covers. */
  minutes: Record<StatCategory, number>;
};

/**
 * Per-day totals for a list of days. UNLOGGED only counts time that has passed, so today
 * is partial and future days are empty. Entries never overlap (one timer at a time, manual
 * entries are checked), so the logged total of a day never exceeds its length.
 */
export function buildDailyHours(input: { days: DayKey[]; logged: MinutesByDay; now: number }): DailyHours[] {
  return input.days.map((day) => {
    const w = dayWindow(day);
    const row = input.logged.get(day) ?? {};
    const minutes = { WORK: 0, BREAK: 0, WASTE: 0, SLEEP: 0, LEISURE: 0, UNLOGGED: 0 } as Record<StatCategory, number>;
    let logged = 0;
    for (const c of STAT_CATEGORIES) {
      if (c === "UNLOGGED") continue;
      minutes[c] = row[c] ?? 0;
      logged += minutes[c];
    }
    const elapsed = Math.max(0, Math.min(input.now, w.end) - w.start) / MINUTE;
    minutes.UNLOGGED = Math.max(0, elapsed - logged);
    return { day, future: w.start >= input.now, minutes };
  });
}

// ---------------------------------------------------------------------------
// Yearly heatmap
// ---------------------------------------------------------------------------

/** Heat levels: 0 = no work, then < 2 h, < 4 h, < 6 h and 6 h or more. */
export const HEAT_THRESHOLDS_HOURS = [2, 4, 6] as const;

export function heatLevel(minutes: number): 0 | 1 | 2 | 3 | 4 {
  if (!(minutes > 0)) return 0;
  const hours = minutes / 60;
  if (hours < HEAT_THRESHOLDS_HOURS[0]) return 1;
  if (hours < HEAT_THRESHOLDS_HOURS[1]) return 2;
  if (hours < HEAT_THRESHOLDS_HOURS[2]) return 3;
  return 4;
}

/** Position in a Saturday-first week: 0 = Saturday ... 6 = Friday. */
export function weekdayIndex(day: DayKey): number {
  return (new Date(`${day}T00:00:00Z`).getUTCDay() + 1) % 7;
}

/** 1 Farvardin to the last day of Esfand of a Jalali year. */
export function jalaliYearRange(year: number): DayRange {
  return { from: jalaliToDayKey(year, 1, 1)!, to: addDays(jalaliToDayKey(year + 1, 1, 1)!, -1) };
}

export function jalaliYearOf(day: DayKey): number {
  return jalaliParts(day).year;
}

export type HeatCell = { day: DayKey; minutes: number; level: 0 | 1 | 2 | 3 | 4; future: boolean };
export type Heatmap = {
  year: number;
  /** Columns of 7 cells (Saturday first); null pads the first and last week. */
  weeks: (HeatCell | null)[][];
  /** The column in which each Jalali month (1-12) starts. */
  months: { month: number; week: number }[];
  totalMinutes: number;
  activeDays: number;
  best: { day: DayKey; minutes: number } | null;
};

export function buildHeatmap(input: { year: number; workMinutes: Map<DayKey, number>; today: DayKey }): Heatmap {
  const range = jalaliYearRange(input.year);
  const weeks: (HeatCell | null)[][] = [];
  const months: Heatmap["months"] = [];
  let column: (HeatCell | null)[] = Array.from({ length: weekdayIndex(range.from) }, () => null);
  let totalMinutes = 0;
  let activeDays = 0;
  let best: Heatmap["best"] = null;

  for (const day of daysInRange(range)) {
    const p = jalaliParts(day);
    if (p.day === 1) months.push({ month: p.month, week: weeks.length });
    const future = day > input.today;
    const minutes = future ? 0 : (input.workMinutes.get(day) ?? 0);
    column.push({ day, minutes, level: heatLevel(minutes), future });
    totalMinutes += minutes;
    if (minutes > 0) activeDays++;
    if (minutes > 0 && (!best || minutes > best.minutes)) best = { day, minutes };
    if (column.length === 7) {
      weeks.push(column);
      column = [];
    }
  }
  if (column.length > 0) weeks.push([...column, ...Array.from({ length: 7 - column.length }, () => null)]);
  return { year: input.year, weeks, months, totalMinutes, activeDays, best };
}

// ---------------------------------------------------------------------------
// Sleep and wake times
// ---------------------------------------------------------------------------

/**
 * The sleep chart uses one vertical axis for both series: minutes since 18:00 of the evening
 * before the wake-up day. Bedtimes around midnight and wake times in the morning then sit on
 * a continuous scale (23:30 = 330, 00:30 = 390, 07:00 = 780).
 */
const AXIS_START_MINUTES = 18 * 60;

export function sleepAxisValue(instant: number, wakeDay: DayKey): number {
  return (instant - (startOfDay(addDays(wakeDay, -1)).getTime() + AXIS_START_MINUTES * MINUTE)) / MINUTE;
}

/** Axis value of a daily target clock time ("HH:mm"). */
export function clockAxisValue(hhmm: string): number {
  return (((parseHHmm(hhmm) - AXIS_START_MINUTES) % 1440) + 1440) % 1440;
}

/** Inverse of the axis mapping, as "HH:mm". */
export function axisToClock(value: number): string {
  const m = (((Math.round(value) + AXIS_START_MINUTES) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

export type SleepSpan = { start: number; end: number };

/**
 * The night's sleep for each wake-up day: the longest completed sleep that ended on that
 * Tehran day and lasted at least the day's minimum (shorter ones are naps, as for the sleep bonuses).
 */
export function mainSleepsByWakeDay(sleeps: SleepSpan[], minMinutesFor: (day: DayKey) => number): Map<DayKey, SleepSpan> {
  const out = new Map<DayKey, SleepSpan>();
  for (const s of sleeps) {
    const length = s.end - s.start;
    const day = dayKeyOf(s.end);
    if (length / MINUTE < minMinutesFor(day)) continue;
    const current = out.get(day);
    if (!current || length > current.end - current.start) out.set(day, s);
  }
  return out;
}

export function average(values: number[]): number | null {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

// ---------------------------------------------------------------------------
// Sessions and coins
// ---------------------------------------------------------------------------

export type SessionRow = { start: number; end: number; noSocialMedia: boolean | null };
export type DaySessions = { day: DayKey; sessions: number; noSocialMedia: number };

/**
 * Qualifying focus sessions per start day (the day their coins belong to) and how many of
 * them were free of social media. The minimum length is the one in effect on each day.
 */
export function sessionsByDay(rows: SessionRow[], days: DayKey[], minMinutesFor: (day: DayKey) => number): DaySessions[] {
  const byDay = new Map(days.map((d) => [d, { day: d, sessions: 0, noSocialMedia: 0 }]));
  for (const r of rows) {
    const day = dayKeyOf(r.start);
    const row = byDay.get(day);
    if (!row || (r.end - r.start) / MINUTE < minMinutesFor(day)) continue;
    row.sessions++;
    if (r.noSocialMedia) row.noSocialMedia++;
  }
  return [...byDay.values()];
}

export type DayCoins = { earned: number; spent: number };
export type CoinPoint = { day: DayKey; earned: number; spent: number; balance: number | null };

/** Earned and spent coins per day and the balance at the end of each day (none for future days). */
export function buildCoinSeries(input: {
  days: DayKey[];
  totals: Map<DayKey, DayCoins>;
  openingBalance: number;
  today: DayKey;
}): CoinPoint[] {
  let balance = input.openingBalance;
  return input.days.map((day) => {
    const t = input.totals.get(day) ?? { earned: 0, spent: 0 };
    balance += t.earned - t.spent;
    return { day, earned: t.earned, spent: t.spent, balance: day > input.today ? null : Math.round(balance * 100) / 100 };
  });
}

export type PeriodSummary = {
  workMinutes: number;
  wasteMinutes: number;
  earned: number;
  spent: number;
  /** Average wake-up as a sleep-axis value (see sleepAxisValue), or null without data. */
  avgWake: number | null;
};

export function summarizePeriod(input: {
  hours: DailyHours[];
  coins: Map<DayKey, DayCoins>;
  wakeValues: number[];
}): PeriodSummary {
  let workMinutes = 0;
  let wasteMinutes = 0;
  let earned = 0;
  let spent = 0;
  for (const h of input.hours) {
    workMinutes += h.minutes.WORK;
    wasteMinutes += h.minutes.WASTE;
    const c = input.coins.get(h.day);
    if (c) {
      earned += c.earned;
      spent += c.spent;
    }
  }
  return { workMinutes, wasteMinutes, earned, spent, avgWake: average(input.wakeValues) };
}

/** Relative change in percent, or null when there is nothing to compare with. */
export function percentChange(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}
