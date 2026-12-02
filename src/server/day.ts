import "server-only";
import { getDb } from "@/lib/db";
import { addDays, dayKeyOf, type DayKey } from "@/lib/time";
import { MINUTE } from "@/lib/rules/intervals";
import { dayWindow, minutesPerDay } from "@/lib/rules/manual";
import { buildTimeline, computeStreak, totalsByCategory, type Category } from "@/lib/rules/timeline";
import { getSettings } from "@/server/settings";
import { getDayTotals } from "@/server/ledger";
import { getActiveEntry, lastLeisureConfirmation, leisureBaseBalance, plannedEndOf } from "@/server/timer";
import { leisureCheckAt } from "@/lib/rules/leisure";

/**
 * The request's notion of "now". Pages are dynamic and render once per request, so reading
 * the clock here is intended; it is passed to client clocks to correct for skew.
 */
export function requestTime(): number {
  return Date.now();
}

/** Serializable view of the running timer for client components. */
export type ActiveTimerDTO = {
  id: string;
  category: Category;
  startedAt: number;
  plannedEnd: number | null;
  taskTitle: string | null;
  /** Only for LEISURE: what the client needs to show the balance draining live. */
  leisure: { baseBalance: number; minutesPerCoin: number; checkAt: number } | null;
};

export async function getActiveTimerDTO(): Promise<ActiveTimerDTO | null> {
  const e = await getActiveEntry();
  if (!e) return null;
  let leisure: ActiveTimerDTO["leisure"] = null;
  if (e.category === "LEISURE") {
    const [baseBalance, settings, lastConfirmedAt] = await Promise.all([
      leisureBaseBalance(e.id),
      getSettings(dayKeyOf(e.startedAt)),
      lastLeisureConfirmation(e.id),
    ]);
    leisure = {
      baseBalance,
      minutesPerCoin: settings.leisureMinutesPerCoin,
      checkAt: leisureCheckAt({ startedAt: e.startedAt.getTime(), lastConfirmedAt, afterMinutes: settings.leisureConfirmAfterMinutes }),
    };
  }
  return {
    id: e.id,
    category: e.category,
    startedAt: e.startedAt.getTime(),
    plannedEnd: plannedEndOf(e),
    taskTitle: e.task?.title ?? null,
    leisure,
  };
}

export type DayEntryDTO = {
  id: string;
  category: Category;
  source: "TIMER" | "MANUAL" | "AUTO";
  start: number;
  end: number | null;
  summary: string | null;
  noSocialMedia: boolean | null;
  taskTitle: string | null;
};

/** Qualifying focus sessions (>= minimum length) started on `day`. */
function qualifyingSessions<T extends { category: string; source: string; start: number; end: number | null }>(
  entries: T[],
  day: DayKey,
  minMinutes: number,
) {
  return entries.filter(
    (e) =>
      e.category === "WORK" &&
      e.source === "TIMER" &&
      e.end !== null &&
      dayKeyOf(e.start) === day &&
      (e.end - e.start) / MINUTE >= minMinutes,
  );
}

export async function getDayOverview(day: DayKey = dayKeyOf(), now: number = Date.now()) {
  const db = getDb();
  const window = dayWindow(day);
  const settings = await getSettings(day);

  const [rows, coins, streakRows] = await Promise.all([
    db.timeEntry.findMany({
      where: {
        deletedAt: null,
        startedAt: { lt: new Date(window.end) },
        OR: [{ endedAt: null }, { endedAt: { gt: new Date(window.start) } }],
      },
      include: { task: { select: { title: true } } },
      orderBy: { startedAt: "asc" },
    }),
    getDayTotals(day),
    db.timeEntry.findMany({
      where: {
        category: "WORK",
        source: "TIMER",
        deletedAt: null,
        endedAt: { not: null },
        startedAt: { gte: new Date(window.start - 400 * 24 * 3600_000) },
      },
      select: { startedAt: true, endedAt: true },
    }),
  ]);

  const entries: DayEntryDTO[] = rows.map((r) => ({
    id: r.id,
    category: r.category,
    source: r.source,
    start: r.startedAt.getTime(),
    end: r.endedAt?.getTime() ?? null,
    summary: r.summary,
    noSocialMedia: r.noSocialMedia,
    taskTitle: r.task?.title ?? null,
  }));

  const segments = buildTimeline({
    window,
    now,
    entries: entries.map((e) => ({ category: e.category, start: e.start, end: e.end })),
    breakMaxMinutes: settings.breakMaxMinutes,
  });

  const sessions = qualifyingSessions(entries, day, settings.minSessionMinutes);
  const activeDays = new Set(
    streakRows
      .filter((r) => (r.endedAt!.getTime() - r.startedAt.getTime()) / MINUTE >= settings.minSessionMinutes)
      .map((r) => dayKeyOf(r.startedAt)),
  );

  let manualMinutes = 0;
  for (const e of entries) {
    if (e.source === "MANUAL" && e.end) manualMinutes += minutesPerDay({ start: e.start, end: e.end }).get(day) ?? 0;
  }

  return {
    day,
    settings,
    entries,
    segments,
    totals: totalsByCategory(segments),
    coins,
    sessionCount: sessions.length,
    noSocialMediaCount: sessions.filter((s) => s.noSocialMedia).length,
    streak: computeStreak(activeDays, day),
    manualMinutesUsed: Math.round(manualMinutes),
    yesterday: addDays(day, -1),
  };
}

export async function getOpenTasks() {
  return getDb().task.findMany({
    where: { deletedAt: null, status: { in: ["OPEN", "IN_PROGRESS"] } },
    select: { id: true, title: true },
    orderBy: { createdAt: "desc" },
  });
}
