import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { getDb, type DbOrTx } from "@/lib/db";
import { MINUTE, clip } from "@/lib/rules/intervals";
import type { Category } from "@/lib/rules/timeline";
import {
  addPiece,
  buildCoinSeries,
  buildDailyHours,
  buildHeatmap,
  clockAxisValue,
  daysInRange,
  jalaliYearRange,
  mainSleepsByWakeDay,
  runningPieces,
  sessionsByDay,
  sleepAxisValue,
  summarizePeriod,
  weekComparisonRanges,
  type DayCoins,
  type DayRange,
  type MinutesByDay,
  type StatsRange,
} from "@/lib/rules/stats";
import { dayKeyOf, endOfDay, startOfDay, type DayKey } from "@/lib/time";
import { getSettingsByDay } from "@/server/settings";
import { getActiveEntry, plannedEndOf } from "@/server/timer";

/** Instants bounding a range of Tehran days: [start of `from`, end of `to`). */
function bounds(range: DayRange) {
  return { start: startOfDay(range.from), end: endOfDay(range.to) };
}

/**
 * Minutes per category per Tehran day for completed entries, computed in SQL.
 * Entries are found through the GiST span index (time_entry_span_idx; the overlap expression
 * must match the index) and split at each midnight by joining them to the day windows, so an
 * entry crossing midnight counts on both days. The running timer is added in TypeScript with
 * the same rules used when it is recorded (see runningPieces).
 */
export async function categoryMinutesByDay(
  range: DayRange,
  now: number,
  options: { categories?: Category[] } = {},
  db: DbOrTx = getDb(),
): Promise<MinutesByDay> {
  const days = daysInRange(range);
  const starts = days.map((d) => startOfDay(d).toISOString());
  const ends = days.map((d) => endOfDay(d).toISOString());
  const { start, end } = bounds(range);
  const categoryFilter = options.categories
    ? Prisma.sql`AND category::text = ANY(${options.categories}::text[])`
    : Prisma.empty;

  const rows = await db.$queryRaw<{ day: string; category: Category; minutes: number }[]>`
    WITH d AS (
      SELECT * FROM unnest(${days}::date[], ${starts}::timestamptz[], ${ends}::timestamptz[]) AS d(day, s, e)
    ), te AS (
      SELECT category, started_at, ended_at FROM time_entry
      WHERE deleted_at IS NULL
        AND tstzrange(started_at, GREATEST(started_at, COALESCE(ended_at, 'infinity'::timestamptz)), '[)')
            && tstzrange(${start.toISOString()}::timestamptz, ${end.toISOString()}::timestamptz, '[)')
        AND ended_at IS NOT NULL
        ${categoryFilter}
    )
    SELECT d.day::text AS day, te.category::text AS category,
      (SUM(EXTRACT(EPOCH FROM (LEAST(te.ended_at, d.e) - GREATEST(te.started_at, d.s)))) / 60)::float8 AS minutes
    FROM d JOIN te ON te.started_at < d.e AND te.ended_at > d.s
    GROUP BY 1, 2`;

  const out: MinutesByDay = new Map();
  for (const r of rows) {
    const row = out.get(r.day) ?? {};
    row[r.category] = Number(r.minutes);
    out.set(r.day, row);
  }

  const active = await getActiveEntry(db);
  if (active) {
    const settings = (await getSettingsByDay(db))(dayKeyOf(active.startedAt));
    const pieces = runningPieces(
      { category: active.category, startedAt: active.startedAt.getTime(), plannedEnd: plannedEndOf(active) },
      now,
      settings.breakMaxMinutes,
    );
    for (const p of pieces) {
      if (options.categories && !options.categories.includes(p.category)) continue;
      const c = clip(p, { start: start.getTime(), end: end.getTime() });
      if (c) addPiece(out, { category: p.category, ...c });
    }
  }
  return out;
}

/** Coins earned (positive rows) and spent (negative rows) per attributed day, like the dashboard. */
export async function coinTotalsByDay(range: DayRange, db: DbOrTx = getDb()): Promise<Map<DayKey, DayCoins>> {
  const rows = await db.$queryRaw<{ day: string; earned: number; spent: number }[]>`
    SELECT day::text AS day,
      COALESCE(SUM(delta) FILTER (WHERE delta > 0), 0)::float8 AS earned,
      COALESCE(-SUM(delta) FILTER (WHERE delta < 0), 0)::float8 AS spent
    FROM ledger_entry
    WHERE day BETWEEN ${range.from}::date AND ${range.to}::date
    GROUP BY day`;
  return new Map(rows.map((r) => [r.day, { earned: Number(r.earned), spent: Number(r.spent) }]));
}

/** Balance at the start of a day (sum of all rows attributed to earlier days). */
export async function balanceBefore(day: DayKey, db: DbOrTx = getDb()): Promise<number> {
  const rows = await db.$queryRaw<{ total: number }[]>`
    SELECT COALESCE(SUM(delta), 0)::float8 AS total FROM ledger_entry WHERE day < ${day}::date`;
  return Number(rows[0]?.total ?? 0);
}

/** Completed focus sessions started within the range. */
async function sessionRows(range: DayRange, db: DbOrTx) {
  const { start, end } = bounds(range);
  const rows = await db.timeEntry.findMany({
    where: { category: "WORK", source: "TIMER", deletedAt: null, endedAt: { not: null }, startedAt: { gte: start, lt: end } },
    select: { startedAt: true, endedAt: true, noSocialMedia: true },
  });
  return rows.map((r) => ({ start: r.startedAt.getTime(), end: r.endedAt!.getTime(), noSocialMedia: r.noSocialMedia }));
}

// A night's sleep never starts more than this long before the day it ends on.
const SLEEP_LOOKBACK_MS = 3 * 24 * 3600_000;

/** Completed sleeps that ended within the range. */
async function sleepRows(range: DayRange, db: DbOrTx) {
  const { start, end } = bounds(range);
  const rows = await db.timeEntry.findMany({
    where: {
      category: "SLEEP",
      deletedAt: null,
      startedAt: { gte: new Date(start.getTime() - SLEEP_LOOKBACK_MS), lt: end },
      endedAt: { gte: start, lt: end },
    },
    select: { startedAt: true, endedAt: true },
  });
  return rows.map((r) => ({ start: r.startedAt.getTime(), end: r.endedAt!.getTime() }));
}

export type TopTask = { id: string; title: string; status: string; minutes: number; estimateMinutes: number };

/**
 * Tasks ranked by linked WORK time inside the range (sessions clipped to the range; a running
 * session counts up to now, capped at its planned length).
 */
export async function topTasks(range: DayRange, now: number, limit = 8, db: DbOrTx = getDb()): Promise<TopTask[]> {
  const { start, end } = bounds(range);
  const until = new Date(Math.min(end.getTime(), now));
  if (until <= start) return [];
  const rows = await db.$queryRaw<{ id: string; title: string; status: string; estimate_minutes: number; minutes: number }[]>`
    WITH te AS (
      SELECT task_id, started_at,
        -- A running session counts up to now, capped at its planned length.
        COALESCE(ended_at, LEAST(${new Date(now).toISOString()}::timestamptz,
          started_at + COALESCE(planned_minutes, 525600) * interval '1 minute')) AS ended_at
      FROM time_entry
      WHERE deleted_at IS NULL AND category = 'WORK' AND task_id IS NOT NULL
        AND tstzrange(started_at, GREATEST(started_at, COALESCE(ended_at, 'infinity'::timestamptz)), '[)')
            && tstzrange(${start.toISOString()}::timestamptz, ${until.toISOString()}::timestamptz, '[)')
    )
    SELECT t.id::text AS id, t.title, t.status::text AS status, t.estimate_minutes,
      (SUM(EXTRACT(EPOCH FROM (LEAST(te.ended_at, ${until.toISOString()}::timestamptz)
        - GREATEST(te.started_at, ${start.toISOString()}::timestamptz)))) / 60)::float8 AS minutes
    FROM te JOIN task t ON t.id = te.task_id
    WHERE t.deleted_at IS NULL AND te.ended_at > te.started_at
    GROUP BY t.id
    HAVING SUM(EXTRACT(EPOCH FROM (LEAST(te.ended_at, ${until.toISOString()}::timestamptz)
      - GREATEST(te.started_at, ${start.toISOString()}::timestamptz)))) > 0
    ORDER BY minutes DESC, t.title
    LIMIT ${limit}`;
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    status: r.status,
    minutes: Number(r.minutes),
    estimateMinutes: r.estimate_minutes,
  }));
}

export type SleepPoint = {
  day: DayKey;
  /** Sleep-axis values (see sleepAxisValue); null when no night was recorded. */
  bed: number | null;
  wake: number | null;
  sleptMinutes: number | null;
  targetBed: number;
  targetWake: number;
};

function sleepPoints(days: DayKey[], sleeps: { start: number; end: number }[], settingsFor: Awaited<ReturnType<typeof getSettingsByDay>>) {
  const nights = mainSleepsByWakeDay(sleeps, (d) => settingsFor(d).minSleepMinutesForBonus);
  return days.map((day): SleepPoint => {
    const s = settingsFor(day);
    const n = nights.get(day);
    return {
      day,
      bed: n ? sleepAxisValue(n.start, day) : null,
      wake: n ? sleepAxisValue(n.end, day) : null,
      sleptMinutes: n ? (n.end - n.start) / MINUTE : null,
      targetBed: clockAxisValue(s.targetBedTime),
      targetWake: clockAxisValue(s.targetWakeTime),
    };
  });
}

/** Everything the range-dependent charts need. */
export async function getRangeStats(range: StatsRange, now: number, db: DbOrTx = getDb()) {
  const days = daysInRange(range);
  const today = dayKeyOf(now);
  const [logged, coinTotals, opening, sessions, sleeps, tasks, settingsFor] = await Promise.all([
    categoryMinutesByDay(range, now, {}, db),
    coinTotalsByDay(range, db),
    balanceBefore(range.from, db),
    sessionRows(range, db),
    sleepRows(range, db),
    topTasks(range, now, 8, db),
    getSettingsByDay(db),
  ]);
  const perDaySessions = sessionsByDay(sessions, days, (d) => settingsFor(d).minSessionMinutes);
  return {
    range,
    days,
    hours: buildDailyHours({ days, logged, now }),
    coins: buildCoinSeries({ days, totals: coinTotals, openingBalance: opening, today }),
    sessions: perDaySessions,
    sleep: sleepPoints(days, sleeps, settingsFor),
    topTasks: tasks,
  };
}

/** This week so far against the same weekdays of last week. */
export async function getWeekSummary(now: number, db: DbOrTx = getDb()) {
  const today = dayKeyOf(now);
  const { thisWeek, lastWeek } = weekComparisonRanges(today);
  const span = { from: lastWeek.from, to: thisWeek.to };
  const [logged, coins, sleeps, settingsFor] = await Promise.all([
    categoryMinutesByDay(span, now, { categories: ["WORK", "WASTE"] }, db),
    coinTotalsByDay(span, db),
    sleepRows(span, db),
    getSettingsByDay(db),
  ]);
  const nights = mainSleepsByWakeDay(sleeps, (d) => settingsFor(d).minSleepMinutesForBonus);
  const summarize = (r: DayRange) => {
    const days = daysInRange(r);
    const wakeValues = days.flatMap((d) => {
      const n = nights.get(d);
      return n ? [sleepAxisValue(n.end, d)] : [];
    });
    return summarizePeriod({ hours: buildDailyHours({ days, logged, now }), coins, wakeValues });
  };
  return { thisWeek: { ...thisWeek, ...summarize(thisWeek) }, lastWeek: { ...lastWeek, ...summarize(lastWeek) } };
}

/** WORK minutes for every day of a Jalali year, laid out as a Saturday-first heatmap. */
export async function getYearHeatmap(year: number, now: number, db: DbOrTx = getDb()) {
  const range = jalaliYearRange(year);
  const work = await categoryMinutesByDay(range, now, { categories: ["WORK"] }, db);
  const workMinutes = new Map([...work].map(([day, row]) => [day, row.WORK ?? 0]));
  return buildHeatmap({ year, workMinutes, today: dayKeyOf(now) });
}
