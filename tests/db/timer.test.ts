/**
 * Timer service against a real (migrated) database with a fake clock.
 * Runs only when TEST_DATABASE_URL is set.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { instantAt } from "@/lib/rules/coins";
import { addDays } from "@/lib/time";

const url = process.env.TEST_DATABASE_URL;
const MIN = 60_000;

// Each run uses fresh far-future days so per-day dedupe keys never collide with earlier runs.
const BASE_DAY = addDays("2100-01-01", Math.floor(Math.random() * 300_000));

type Timer = typeof import("@/server/timer");
type DbModule = typeof import("@/lib/db");

describe.skipIf(!url)("timer service", () => {
  let timer: Timer;
  let db: ReturnType<DbModule["getDb"]>;
  let dayIndex = 0;
  let day: string;
  const at = (hhmm: string, plusMinutes = 0, d = day) => instantAt(d, hhmm) + plusMinutes * MIN;
  const setNow = (ms: number) => vi.setSystemTime(new Date(ms));

  async function ledgerFor(sourceId: string) {
    const rows = await db.ledgerEntry.findMany({ where: { sourceId }, orderBy: { id: "asc" } });
    return rows.map((r) => ({ reason: r.reason, delta: Number(r.delta) }));
  }

  async function fullSession(start: number, minutes = 50, noSocialMedia = false) {
    setNow(start);
    const s = await timer.startFocus({});
    setNow(start + minutes * MIN);
    const res = await timer.finishFocus({ summary: "work", noSocialMedia });
    setNow(start + minutes * MIN + 5 * MIN);
    await timer.stopTimer();
    return { id: s.id, res };
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.SESSION_SECRET ??= "test-only-session-secret-0123456789abcdef";
    vi.useFakeTimers({ toFake: ["Date"] });
    timer = await import("@/server/timer");
    db = (await import("@/lib/db")).getDb();
  });

  afterAll(async () => {
    vi.useRealTimers();
    await db?.timeEntry.deleteMany({});
    await db?.$disconnect();
  });

  beforeEach(async () => {
    day = addDays(BASE_DAY, dayIndex);
    dayIndex += 3;
    await db.timeEntry.deleteMany({});
  });

  it("awards 10 + 2 coins for a full session, caps it at 50 minutes and starts a break", async () => {
    setNow(at("09:00"));
    const session = await timer.startFocus({});
    expect(session.plannedMinutes).toBe(50);
    await expect(timer.startFocus({})).rejects.toMatchObject({ code: "already_running" });

    // The summary is written 7 minutes after the countdown ended.
    setNow(at("09:57"));
    const res = await timer.finishFocus({ summary: "Wrote chapter two", noSocialMedia: true });
    expect(res.coins).toMatchObject({ minutes: 50, base: 10, bonus: 2, total: 12 });

    const saved = await db.timeEntry.findUniqueOrThrow({ where: { id: session.id } });
    expect(saved.endedAt!.getTime()).toBe(at("09:50"));
    expect(saved.summary).toBe("Wrote chapter two");
    expect(await ledgerFor(session.id)).toEqual([
      { reason: "SESSION", delta: 10 },
      { reason: "NO_SOCIAL_MEDIA", delta: 2 },
    ]);

    const brk = await timer.getActiveEntry();
    expect(brk).toMatchObject({ category: "BREAK", source: "AUTO", parentId: session.id });
    expect(brk!.startedAt.getTime()).toBe(at("09:50"));

    const audits = await db.auditLog.count({ where: { entityType: "TimeEntry", entityId: session.id } });
    expect(audits).toBe(2); // create + update
  });

  it("keeps a 15-minute break as BREAK and turns the rest into WASTE", async () => {
    setNow(at("09:00"));
    const s = await timer.startFocus({});
    setNow(at("09:50"));
    await timer.finishFocus({ summary: "x", noSocialMedia: false });

    setNow(at("10:05"));
    await timer.stopTimer();
    let entries = await db.timeEntry.findMany({ where: { parentId: s.id } });
    expect(entries).toHaveLength(1);
    expect(entries[0].endedAt!.getTime()).toBe(at("10:05"));

    setNow(at("11:00"));
    const s2 = await timer.startFocus({});
    setNow(at("11:50"));
    await timer.finishFocus({ summary: "y", noSocialMedia: false });
    // Starting the next session 40 minutes into the break ends it with 25 minutes of waste.
    setNow(at("12:30"));
    await timer.startFocus({});
    const brk = await db.timeEntry.findFirstOrThrow({ where: { parentId: s2.id, category: "BREAK" } });
    expect(brk.endedAt!.getTime()).toBe(at("12:05"));
    entries = await db.timeEntry.findMany({ where: { parentId: brk.id } });
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ category: "WASTE", source: "AUTO" });
    expect(entries[0].startedAt.getTime()).toBe(at("12:05"));
    expect(entries[0].endedAt!.getTime()).toBe(at("12:30"));
  });

  it("pays 0.2/min for short sessions and nothing (not even the bonus) under 25 minutes", async () => {
    const short = await fullSession(at("08:00"), 30, true);
    expect(short.res.coins).toMatchObject({ base: 6, bonus: 2 });
    const tiny = await fullSession(at("09:00"), 10, true);
    expect(tiny.res.coins.total).toBe(0);
    expect(await ledgerFor(tiny.id)).toEqual([]);
  });

  it("multiplies from the 5th qualifying session of the day", async () => {
    const results = [];
    for (let i = 0; i < 5; i++) results.push(await fullSession(at("08:00", i * 60)));
    // A short, non-qualifying session in between does not count.
    await fullSession(at("13:00"), 10);
    expect(results.map((r) => r.res.coins.base)).toEqual([10, 10, 10, 10, 12.5]);
    const sixth = await fullSession(at("14:00"));
    expect(sixth.res.coins.base).toBe(12.5);
  });

  it("enforces the manual entry window, daily limit and overlaps", async () => {
    setNow(at("15:00"));
    await timer.addManualEntry({ category: "WASTE", start: at("14:00"), end: at("14:40") });
    await expect(timer.addManualEntry({ category: "WASTE", start: at("14:40"), end: at("15:00") + 1 })).resolves.toBeTruthy();
    await expect(timer.addManualEntry({ category: "BREAK", start: at("13:30"), end: at("13:31") })).rejects.toMatchObject({
      code: "manual_invalid",
      detail: { code: "daily_limit" },
    });

    await db.timeEntry.deleteMany({});
    await expect(timer.addManualEntry({ category: "WORK", start: at("12:59"), end: at("13:10") })).rejects.toMatchObject({
      detail: { code: "too_old" },
    });
    setNow(at("15:00"));
    await timer.startFocus({});
    setNow(at("15:20"));
    await expect(timer.addManualEntry({ category: "WASTE", start: at("15:10"), end: at("15:20") })).rejects.toMatchObject({
      detail: { code: "overlap" },
    });
  });

  it("deletes only unlocked manual entries", async () => {
    setNow(at("10:00"));
    const manual = await timer.addManualEntry({ category: "WASTE", start: at("09:30"), end: at("09:45") });
    await timer.deleteManualEntry(manual.id);
    expect((await db.timeEntry.findUniqueOrThrow({ where: { id: manual.id } })).deletedAt).not.toBeNull();
    expect(await db.auditLog.count({ where: { entityId: manual.id, action: "DELETE" } })).toBe(1);

    const session = await fullSession(at("11:00"));
    await expect(timer.deleteManualEntry(session.id)).rejects.toMatchObject({ code: "not_manual" });

    const old = await timer.addManualEntry({ category: "WASTE", start: at("12:00") - 30 * MIN, end: at("12:00") - 15 * MIN }).catch(() => null);
    expect(old).toBeNull(); // outside the 2h window at this point in time
    const lockedDayEntry = await db.timeEntry.create({
      data: { category: "WASTE", source: "MANUAL", startedAt: new Date(at("09:00")), endedAt: new Date(at("09:10")) },
    });
    // Two days later the day is locked (24h after it ended).
    setNow(at("10:00", 0, addDays(day, 2)));
    await expect(timer.deleteManualEntry(lockedDayEntry.id)).rejects.toMatchObject({ code: "day_locked" });
  });

  it("grants bed/wake bonuses within the target windows, once per night", async () => {
    setNow(at("23:45"));
    await timer.goToSleep();
    await expect(timer.goToSleep()).rejects.toMatchObject({ code: "sleeping" });
    setNow(at("07:20", 0, addDays(day, 1)));
    const res = await timer.wakeUp();
    expect(res.bonuses).toEqual([
      { kind: "bed", coins: 5 },
      { kind: "wake", coins: 5 },
    ]);

    // Late to bed, early nap-length sleep: nothing.
    setNow(at("01:30", 0, addDays(day, 2)));
    await timer.goToSleep();
    setNow(at("03:00", 0, addDays(day, 2)));
    expect((await timer.wakeUp()).bonuses).toEqual([]);
  });

  it("grants the full-day bonus when waking hours are logged within 30 minutes", async () => {
    // Previous night's sleep ended at 07:00.
    await db.timeEntry.create({
      data: { category: "SLEEP", source: "TIMER", startedAt: new Date(at("23:30", 0, addDays(day, -1))), endedAt: new Date(at("07:00")) },
    });
    await db.timeEntry.create({
      data: { category: "WORK", source: "MANUAL", startedAt: new Date(at("07:00")), endedAt: new Date(at("23:10")) },
    });
    setNow(at("23:35"));
    const res = await timer.goToSleep();
    expect(res.fullDay).toMatchObject({ coins: 3, unloggedMinutes: 25 });

    // Next day: 2 hours unlogged -> no bonus.
    setNow(at("07:00", 0, addDays(day, 1)));
    await timer.wakeUp();
    await db.timeEntry.create({
      data: { category: "WORK", source: "MANUAL", startedAt: new Date(at("07:00", 0, addDays(day, 1))), endedAt: new Date(at("21:00", 0, addDays(day, 1))) },
    });
    setNow(at("23:00", 0, addDays(day, 1)));
    expect((await timer.goToSleep()).fullDay).toBeNull();
  });

  it("requires the session summary before sleeping", async () => {
    setNow(at("22:00"));
    await timer.startFocus({});
    await expect(timer.goToSleep()).rejects.toMatchObject({ code: "session_needs_summary" });
    await expect(timer.stopTimer()).rejects.toMatchObject({ code: "session_needs_summary" });
  });
});
