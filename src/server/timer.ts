import "server-only";
import type { TimeCategory, TimeEntry } from "@/generated/prisma/client";
import { getDb, type DbOrTx, type Tx } from "@/lib/db";
import { dayKeyOf, isDayLocked, type DayKey } from "@/lib/time";
import { MINUTE, splitBreak, uncoveredMinutes, type Interval } from "@/lib/rules/intervals";
import { computeSessionCoins, computeSleepBonuses, qualifiesForFullDay, type SessionCoins } from "@/lib/rules/coins";
import { minutesPerDay, validateManualEntry, type ManualError } from "@/lib/rules/manual";
import { planLeisureCharges } from "@/lib/rules/leisure";
import { appendLedger, getBalance } from "@/server/ledger";
import { getSettings } from "@/server/settings";
import { writeAudit } from "@/server/audit";

export type TimerErrorCode =
  | "already_running"
  | "no_active_timer"
  | "session_needs_summary"
  | "not_in_session"
  | "sleeping"
  | "not_sleeping"
  | "task_unavailable"
  | "day_locked"
  | "not_manual"
  | "not_found"
  | "manual_invalid"
  | "leisure_running";

export class TimerError extends Error {
  constructor(
    public code: TimerErrorCode,
    public detail?: ManualError,
  ) {
    super(code);
    this.name = "TimerError";
  }
}

export const MANUAL_CATEGORIES = ["WORK", "BREAK", "WASTE"] as const satisfies readonly TimeCategory[];
export type ManualCategory = (typeof MANUAL_CATEGORIES)[number];

// Serializes all timer mutations so concurrent requests cannot interleave.
const TIMER_LOCK_KEY = 724_501;

export async function inTimerTx<T>(fn: (tx: Tx, now: number) => Promise<T>): Promise<T> {
  return getDb().$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${TIMER_LOCK_KEY})`;
    return fn(tx, Date.now());
  });
}

export async function getActiveEntry(db: DbOrTx = getDb()) {
  return db.timeEntry.findFirst({
    where: { endedAt: null, deletedAt: null },
    include: { task: { select: { id: true, title: true } } },
  });
}

export function plannedEndOf(e: Pick<TimeEntry, "startedAt" | "plannedMinutes">): number | null {
  return e.plannedMinutes ? e.startedAt.getTime() + e.plannedMinutes * MINUTE : null;
}

async function updateEntry(tx: Tx, before: TimeEntry, data: Partial<Pick<TimeEntry, "endedAt" | "summary" | "noSocialMedia" | "deletedAt">>, action: "UPDATE" | "DELETE" = "UPDATE") {
  const after = await tx.timeEntry.update({ where: { id: before.id }, data });
  await writeAudit(tx, { action, entityType: "TimeEntry", entityId: after.id, before, after });
  return after;
}

async function createEntry(tx: Tx, data: Parameters<Tx["timeEntry"]["create"]>[0]["data"]) {
  const row = await tx.timeEntry.create({ data });
  await writeAudit(tx, { action: "CREATE", entityType: "TimeEntry", entityId: row.id, after: row });
  return row;
}

/** Close a running non-focus timer at `at`. A BREAK beyond the maximum is split into BREAK + WASTE. */
async function closeRunning(tx: Tx, entry: TimeEntry, at: number) {
  if (entry.category === "WORK") throw new TimerError("session_needs_summary");
  const start = entry.startedAt.getTime();
  const end = Math.max(at, start);
  if (entry.category === "LEISURE") {
    await updateEntry(tx, entry, { endedAt: new Date(end) });
    await settleLeisure(tx, entry, end, true);
    return;
  }
  if (entry.category !== "BREAK") {
    await updateEntry(tx, entry, { endedAt: new Date(end) });
    return;
  }
  const settings = await getSettings(dayKeyOf(start), tx);
  const split = splitBreak(start, end, settings.breakMaxMinutes);
  await updateEntry(tx, entry, { endedAt: new Date(split.breakEnd) });
  if (split.waste) {
    await createEntry(tx, {
      category: "WASTE",
      source: "AUTO",
      startedAt: new Date(split.waste.start),
      endedAt: new Date(split.waste.end),
      parentId: entry.id,
    });
    console.info(`[timer] Break ${entry.id} exceeded ${settings.breakMaxMinutes} min; recorded overflow as WASTE`);
  }
}

// ---------------------------------------------------------------------------
// Focus sessions
// ---------------------------------------------------------------------------

export async function startFocus(input: { taskId?: string | null }) {
  return inTimerTx(async (tx, now) => {
    const active = await getActiveEntry(tx);
    if (active?.category === "WORK") throw new TimerError("already_running");
    if (active?.category === "SLEEP") throw new TimerError("sleeping");
    if (active) await closeRunning(tx, active, now);

    if (input.taskId) {
      const task = await tx.task.findFirst({
        where: { id: input.taskId, deletedAt: null, status: { in: ["OPEN", "IN_PROGRESS"] } },
      });
      if (!task) throw new TimerError("task_unavailable");
    }
    const settings = await getSettings(dayKeyOf(now), tx);
    return createEntry(tx, {
      category: "WORK",
      source: "TIMER",
      startedAt: new Date(now),
      plannedMinutes: settings.focusMinutes,
      taskId: input.taskId || null,
    });
  });
}

/** 1-based position of a session among the day's qualifying sessions. */
async function sessionNumberFor(tx: Tx, entry: TimeEntry, day: DayKey, minSessionMinutes: number) {
  // A Tehran day is at most 24h long; look back far enough and filter by day key in JS.
  const lookback = new Date(entry.startedAt.getTime() - 36 * 3600_000);
  const candidates = await tx.timeEntry.findMany({
    where: {
      category: "WORK",
      source: "TIMER",
      deletedAt: null,
      endedAt: { not: null },
      id: { not: entry.id },
      startedAt: { gte: lookback, lt: entry.startedAt },
    },
    select: { startedAt: true, endedAt: true },
  });
  const prior = candidates.filter(
    (c) => dayKeyOf(c.startedAt) === day && (c.endedAt!.getTime() - c.startedAt.getTime()) / MINUTE >= minSessionMinutes,
  ).length;
  return prior + 1;
}

export type FinishResult = { coins: SessionCoins; entryId: string };

/**
 * End the running focus session. The session is capped at its planned length, so time
 * after the countdown reached zero is not counted as work; the automatic BREAK starts at
 * the session's end (and turns into WASTE after the maximum break length).
 */
export async function finishFocus(input: { summary: string; noSocialMedia: boolean }): Promise<FinishResult> {
  return inTimerTx(async (tx, now) => {
    const active = await getActiveEntry(tx);
    if (!active || active.category !== "WORK") throw new TimerError("not_in_session");
    const start = active.startedAt.getTime();
    const end = Math.min(now, plannedEndOf(active) ?? now);
    const day = dayKeyOf(start);
    const settings = await getSettings(day, tx);
    const sessionNumber = await sessionNumberFor(tx, active, day, settings.minSessionMinutes);
    const coins = computeSessionCoins({
      durationMs: end - start,
      sessionNumber,
      noSocialMedia: input.noSocialMedia,
      rules: settings,
    });

    const { task: _task, ...before } = active;
    void _task;
    await updateEntry(tx, before, {
      endedAt: new Date(end),
      summary: input.summary,
      noSocialMedia: input.noSocialMedia,
    });

    const source = { day, sourceType: "TimeEntry", sourceId: active.id };
    if (coins.base > 0) {
      await appendLedger(tx, {
        ...source,
        delta: coins.base,
        reason: "SESSION",
        dedupeKey: `session:${active.id}`,
        note: `${coins.minutes} min, session #${sessionNumber}${coins.multiplied ? ` x${settings.sessionMultiplier}` : ""}`,
      });
    }
    if (coins.bonus > 0) {
      await appendLedger(tx, { ...source, delta: coins.bonus, reason: "NO_SOCIAL_MEDIA", dedupeKey: `nsm:${active.id}` });
    }

    await createEntry(tx, { category: "BREAK", source: "AUTO", startedAt: new Date(end), parentId: active.id });
    console.info(`[timer] Session ${active.id} finished: ${coins.minutes} min, ${coins.total} coins`);
    return { coins, entryId: active.id };
  });
}

/** Stop a running BREAK (or other non-focus, non-sleep timer). */
export async function stopTimer() {
  return inTimerTx(async (tx, now) => {
    const active = await getActiveEntry(tx);
    if (!active) throw new TimerError("no_active_timer");
    if (active.category === "SLEEP") throw new TimerError("sleeping");
    const { task: _task, ...entry } = active;
    void _task;
    await closeRunning(tx, entry, now);
  });
}

// ---------------------------------------------------------------------------
// Sleep
// ---------------------------------------------------------------------------

export type SleepResult = { fullDay: { coins: number; unloggedMinutes: number } | null };

/**
 * "I went to sleep": closes the running timer, evaluates the full-day logging bonus for the
 * waking period since the last wake-up, and starts a SLEEP timer.
 */
export async function goToSleep(): Promise<SleepResult> {
  return inTimerTx(async (tx, now) => {
    const active = await getActiveEntry(tx);
    if (active?.category === "WORK") throw new TimerError("session_needs_summary");
    if (active?.category === "SLEEP") throw new TimerError("sleeping");
    if (active) {
      const { task: _task, ...entry } = active;
      void _task;
      await closeRunning(tx, entry, now);
    }

    let fullDay: SleepResult["fullDay"] = null;
    const lastSleep = await tx.timeEntry.findFirst({
      where: { category: "SLEEP", deletedAt: null, endedAt: { not: null, lte: new Date(now) } },
      orderBy: { endedAt: "desc" },
    });
    if (lastSleep?.endedAt) {
      const window: Interval = { start: lastSleep.endedAt.getTime(), end: now };
      const wakeDay = dayKeyOf(window.start);
      const settings = await getSettings(wakeDay, tx);
      const entries = await tx.timeEntry.findMany({
        where: { deletedAt: null, startedAt: { lt: new Date(window.end) }, endedAt: { gt: new Date(window.start) } },
        select: { startedAt: true, endedAt: true },
      });
      const unlogged = uncoveredMinutes(
        window,
        entries.map((e) => ({ start: e.startedAt.getTime(), end: e.endedAt!.getTime() })),
      );
      const wakingMinutes = (window.end - window.start) / MINUTE;
      if (qualifiesForFullDay({ wakingMinutes, unloggedMinutes: unlogged, rules: settings }) && settings.fullDayBonus > 0) {
        const row = await appendLedger(tx, {
          day: wakeDay,
          delta: settings.fullDayBonus,
          reason: "FULL_DAY_LOGGED",
          dedupeKey: `full-day:${wakeDay}`,
          note: `${Math.round(unlogged)} min unlogged`,
        });
        if (row) fullDay = { coins: settings.fullDayBonus, unloggedMinutes: unlogged };
      }
    }

    await createEntry(tx, { category: "SLEEP", source: "TIMER", startedAt: new Date(now) });
    return { fullDay };
  });
}

export type WakeResult = { bonuses: { kind: "bed" | "wake"; coins: number }[]; sleptMinutes: number };

/** "I woke up": ends the SLEEP timer and grants bed/wake bonuses when within the target windows. */
export async function wakeUp(): Promise<WakeResult> {
  return inTimerTx(async (tx, now) => {
    const active = await getActiveEntry(tx);
    if (!active || active.category !== "SLEEP") throw new TimerError("not_sleeping");
    const { task: _task, ...entry } = active;
    void _task;
    const sleptAt = entry.startedAt.getTime();
    await updateEntry(tx, entry, { endedAt: new Date(now) });

    const settings = await getSettings(dayKeyOf(now), tx);
    const bonuses = computeSleepBonuses({ sleptAt, wokeAt: now, rules: settings });
    const granted: WakeResult["bonuses"] = [];
    for (const b of bonuses) {
      const row = await appendLedger(tx, {
        day: b.day,
        delta: b.coins,
        reason: b.kind === "bed" ? "SLEEP_BED" : "SLEEP_WAKE",
        dedupeKey: `sleep-${b.kind}:${b.day}`,
        sourceType: "TimeEntry",
        sourceId: entry.id,
        note: `${Math.round(b.diffMinutes)} min from target`,
      });
      if (row) granted.push({ kind: b.kind, coins: b.coins });
    }
    return { bonuses: granted, sleptMinutes: (now - sleptAt) / MINUTE };
  });
}

// ---------------------------------------------------------------------------
// Leisure (spends coins)
// ---------------------------------------------------------------------------

/** Coins charged so far for one leisure timer (positive). */
async function leisureCharged(db: DbOrTx, entryId: string): Promise<number> {
  const agg = await db.ledgerEntry.aggregate({
    _sum: { delta: true },
    where: { reason: "LEISURE", sourceType: "TimeEntry", sourceId: entryId },
  });
  return -Number(agg._sum.delta ?? 0);
}

/** Balance excluding one leisure timer's own charges (base for the live balance). */
export async function leisureBaseBalance(entryId: string, db: DbOrTx = getDb()): Promise<number> {
  const [balance, charged] = await Promise.all([getBalance(db), leisureCharged(db, entryId)]);
  return balance + charged;
}

/**
 * Deduct the coins due for a leisure timer up to `until`. The rate is the one in effect on
 * the day the timer started. Each row's dedupe key carries the cumulative charge in cents,
 * so settling twice for the same time can never charge twice.
 */
async function settleLeisure(tx: Tx, entry: Pick<TimeEntry, "id" | "startedAt">, until: number, final: boolean) {
  const startedAt = entry.startedAt.getTime();
  const settings = await getSettings(dayKeyOf(startedAt), tx);
  const charges = planLeisureCharges({
    startedAt,
    until,
    charged: await leisureCharged(tx, entry.id),
    minutesPerCoin: settings.leisureMinutesPerCoin,
    final,
  });
  for (const c of charges) {
    await appendLedger(tx, {
      day: c.day,
      delta: -c.delta,
      reason: "LEISURE",
      sourceType: "TimeEntry",
      sourceId: entry.id,
      dedupeKey: `leisure:${entry.id}:${Math.round(c.cumulative * 100)}`,
      note: `${formatMinutesNote(c.cumulative * settings.leisureMinutesPerCoin)} min of leisure so far`,
    });
  }
  return charges;
}

function formatMinutesNote(minutes: number) {
  return Math.round(minutes * 10) / 10;
}

export type LeisureStart = { entryId: string; balance: number; minutesPerCoin: number };

/** Start the LEISURE timer. Any running break ends; a focus session or sleep must end first. */
export async function startLeisure(): Promise<LeisureStart> {
  return inTimerTx(async (tx, now) => {
    const active = await getActiveEntry(tx);
    if (active?.category === "WORK") throw new TimerError("session_needs_summary");
    if (active?.category === "SLEEP") throw new TimerError("sleeping");
    if (active?.category === "LEISURE") throw new TimerError("leisure_running");
    if (active) {
      const { task: _task, ...entry } = active;
      void _task;
      await closeRunning(tx, entry, now);
    }
    const settings = await getSettings(dayKeyOf(now), tx);
    const entry = await createEntry(tx, { category: "LEISURE", source: "TIMER", startedAt: new Date(now) });
    const balance = await getBalance(tx);
    console.info(`[timer] Leisure ${entry.id} started with a balance of ${balance} coins`);
    return { entryId: entry.id, balance, minutesPerCoin: settings.leisureMinutesPerCoin };
  });
}

/**
 * Charge the running leisure timer for the whole minutes elapsed so far. Called periodically
 * by the server (see instrumentation.ts) and on page loads; cheap when no leisure is running.
 */
export async function settleActiveLeisure(): Promise<number> {
  const running = await getDb().timeEntry.findFirst({
    where: { endedAt: null, deletedAt: null, category: "LEISURE" },
    select: { id: true },
  });
  if (!running) return 0;
  return inTimerTx(async (tx, now) => {
    const active = await getActiveEntry(tx);
    if (active?.category !== "LEISURE") return 0;
    const charges = await settleLeisure(tx, active, now, false);
    return charges.reduce((s, c) => s + c.delta, 0);
  });
}

/** Last time the user confirmed a long leisure timer was intentional, if ever. */
export async function lastLeisureConfirmation(entryId: string, db: DbOrTx = getDb()): Promise<number | null> {
  const row = await db.auditLog.findFirst({
    where: { action: "LEISURE_CONFIRMED", entityType: "TimeEntry", entityId: entryId },
    orderBy: { id: "desc" },
    select: { at: true },
  });
  return row?.at.getTime() ?? null;
}

/**
 * "Yes, I'm still on leisure": recorded in the audit log, which also resets the next
 * "still on leisure?" check. The timer is never stopped automatically and keeps charging.
 */
export async function confirmLeisure() {
  return inTimerTx(async (tx, now) => {
    const active = await getActiveEntry(tx);
    if (active?.category !== "LEISURE") throw new TimerError("no_active_timer");
    await writeAudit(tx, {
      action: "LEISURE_CONFIRMED",
      entityType: "TimeEntry",
      entityId: active.id,
      meta: { runningMinutes: Math.round((now - active.startedAt.getTime()) / MINUTE) },
    });
    return { confirmedAt: now };
  });
}

// ---------------------------------------------------------------------------
// Manual entries
// ---------------------------------------------------------------------------

export async function addManualEntry(input: { category: ManualCategory; start: number; end: number }) {
  return inTimerTx(async (tx, now) => {
    const settings = await getSettings(dayKeyOf(now), tx);
    const interval: Interval = { start: input.start, end: Math.min(input.end, now) };

    for (const day of minutesPerDay(interval).keys()) {
      if (isDayLocked(day, settings.dayLockHours, new Date(now))) throw new TimerError("day_locked");
    }

    // Manual minutes already used on the affected days (the window spans at most two days).
    const since = new Date(now - (settings.manualWindowMinutes + 48 * 60) * MINUTE);
    const manual = await tx.timeEntry.findMany({
      where: { source: "MANUAL", deletedAt: null, startedAt: { gte: since } },
      select: { startedAt: true, endedAt: true },
    });
    const usedMinutesByDay = new Map<DayKey, number>();
    for (const m of manual) {
      for (const [day, minutes] of minutesPerDay({ start: m.startedAt.getTime(), end: m.endedAt!.getTime() })) {
        usedMinutesByDay.set(day, (usedMinutesByDay.get(day) ?? 0) + minutes);
      }
    }

    const overlapping = await tx.timeEntry.findMany({
      where: {
        deletedAt: null,
        startedAt: { lt: new Date(interval.end) },
        OR: [{ endedAt: null }, { endedAt: { gt: new Date(interval.start) } }],
      },
      select: { startedAt: true, endedAt: true },
    });
    const existing = overlapping.map((e) => ({ start: e.startedAt.getTime(), end: e.endedAt?.getTime() ?? now }));

    const error = validateManualEntry({ interval, now, rules: settings, usedMinutesByDay, existing });
    if (error) throw new TimerError("manual_invalid", error);

    return createEntry(tx, {
      category: input.category,
      source: "MANUAL",
      startedAt: new Date(interval.start),
      endedAt: new Date(interval.end),
    });
  });
}

/** Only manual entries can be deleted (soft delete), and only while their day is unlocked. */
export async function deleteManualEntry(id: string) {
  return inTimerTx(async (tx, now) => {
    const entry = await tx.timeEntry.findFirst({ where: { id, deletedAt: null } });
    if (!entry) throw new TimerError("not_found");
    if (entry.source !== "MANUAL") throw new TimerError("not_manual");
    const day = dayKeyOf(entry.startedAt);
    const settings = await getSettings(day, tx);
    if (isDayLocked(day, settings.dayLockHours, new Date(now))) throw new TimerError("day_locked");
    await updateEntry(tx, entry, { deletedAt: new Date(now) }, "DELETE");
  });
}
