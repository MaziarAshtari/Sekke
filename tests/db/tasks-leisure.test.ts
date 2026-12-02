/**
 * Task reward rules, estimate locking and leisure spending against a real (migrated) database.
 * Runs only when TEST_DATABASE_URL is set.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { instantAt } from "@/lib/rules/coins";
import { addDays } from "@/lib/time";

const url = process.env.TEST_DATABASE_URL;
const MIN = 60_000;
const BASE_DAY = addDays("2100-01-01", Math.floor(Math.random() * 300_000));

type Timer = typeof import("@/server/timer");
type Tasks = typeof import("@/server/tasks");
type Ledger = typeof import("@/server/ledger");

describe.skipIf(!url)("tasks and leisure", () => {
  let timer: Timer;
  let tasks: Tasks;
  let ledger: Ledger;
  let db: ReturnType<typeof import("@/lib/db")["getDb"]>;
  let dayIndex = 0;
  let day: string;
  const at = (hhmm: string, plusMinutes = 0, d = day) => instantAt(d, hhmm) + plusMinutes * MIN;
  const setNow = (ms: number) => vi.setSystemTime(new Date(ms));
  // Raw SQL bypasses the service layer (and Prisma's error rewording) to test the DB triggers.
  let client: pg.Client;
  const sql = (text: string, params: unknown[]) => client.query(text, params);

  /** Work a focus session of `minutes` linked to the task. */
  async function work(taskId: string, start: number, minutes: number) {
    setNow(start);
    await timer.startFocus({ taskId });
    setNow(start + minutes * MIN);
    await timer.finishFocus({ summary: "task work", noSocialMedia: false });
    setNow(start + minutes * MIN + MIN);
    await timer.stopTimer();
  }

  /** Bring the global balance to exactly `target` with a correction row. */
  async function setBalance(target: number) {
    const current = await ledger.getBalance();
    await ledger.appendLedger(db, { delta: target - current, reason: "CORRECTION", note: "test balance" });
    expect(await ledger.getBalance()).toBeCloseTo(target, 2);
  }

  async function taskLedger(id: string) {
    return db.ledgerEntry.findMany({ where: { sourceType: "Task", sourceId: id } });
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.SESSION_SECRET ??= "test-only-session-secret-0123456789abcdef";
    vi.useFakeTimers({ toFake: ["Date"] });
    timer = await import("@/server/timer");
    tasks = await import("@/server/tasks");
    ledger = await import("@/server/ledger");
    db = (await import("@/lib/db")).getDb();
    client = new pg.Client({ connectionString: url });
    await client.connect();
  });

  afterAll(async () => {
    vi.useRealTimers();
    await db?.timeEntry.deleteMany({});
    await db?.$disconnect();
    await client?.end();
  });

  beforeEach(async () => {
    day = addDays(BASE_DAY, dayIndex);
    dayIndex += 3;
    await db.timeEntry.deleteMany({});
    setNow(at("08:00"));
  });

  // -------------------------------------------------------------------------
  // Tasks
  // -------------------------------------------------------------------------

  it("freezes the reward at creation and pays it once when >= 50% was worked", async () => {
    const task = await tasks.createTask({ title: "Report", estimateMinutes: 120 });
    expect(Number(task.rewardCoins)).toBe(10);
    expect(task.minWorkRatio).toBe(0.5);

    await work(task.id, at("09:00"), 50);
    await work(task.id, at("10:00"), 10);

    setNow(at("12:00"));
    const res = await tasks.completeTask(task.id);
    expect(res).toMatchObject({ rewarded: true, coins: 10 });
    expect(res.workMinutes).toBe(60);
    const rows = await taskLedger(task.id);
    expect(rows.map((r) => [r.reason, Number(r.delta), r.dedupeKey])).toEqual([["TASK_COMPLETED", 10, `task:${task.id}`]]);

    // A second completion cannot pay again.
    await expect(tasks.completeTask(task.id)).rejects.toMatchObject({ code: "not_open" });
    await expect(tasks.completeTask(task.id, { withoutReward: true })).rejects.toMatchObject({ code: "not_open" });
    expect(await taskLedger(task.id)).toHaveLength(1);
  });

  it("reports the shortfall below 50% and completes without reward only when asked", async () => {
    const task = await tasks.createTask({ title: "Short", estimateMinutes: 180 });
    await work(task.id, at("09:00"), 50);

    setNow(at("11:00"));
    await expect(tasks.completeTask(task.id)).rejects.toMatchObject({
      code: "shortfall",
      detail: { eligible: false, requiredMinutes: 90, shortfallMinutes: 40, workMinutes: 50 },
    });
    expect((await db.task.findUniqueOrThrow({ where: { id: task.id } })).status).toBe("OPEN");

    const res = await tasks.completeTask(task.id, { withoutReward: true });
    expect(res).toMatchObject({ rewarded: false, coins: 0 });
    const saved = await db.task.findUniqueOrThrow({ where: { id: task.id } });
    expect(saved).toMatchObject({ status: "DONE", rewarded: false });
    expect(await taskLedger(task.id)).toHaveLength(0);
  });

  it("refuses completion while a linked session is running", async () => {
    const task = await tasks.createTask({ title: "Busy", estimateMinutes: 60 });
    setNow(at("09:00"));
    await timer.startFocus({ taskId: task.id });
    setNow(at("09:40"));
    await expect(tasks.completeTask(task.id)).rejects.toMatchObject({ code: "session_running" });
    await expect(tasks.cancelTask(task.id)).rejects.toMatchObject({ code: "session_running" });
  });

  it("cancelled tasks earn nothing and cannot be reopened or completed", async () => {
    const task = await tasks.createTask({ title: "Dropped", estimateMinutes: 60 });
    await work(task.id, at("09:00"), 50);
    await tasks.cancelTask(task.id);
    await expect(tasks.completeTask(task.id)).rejects.toMatchObject({ code: "not_open" });
    expect(await taskLedger(task.id)).toHaveLength(0);
    // Cancelled tasks cannot be picked for new sessions.
    setNow(at("11:00"));
    await expect(timer.startFocus({ taskId: task.id })).rejects.toMatchObject({ code: "task_unavailable" });

    await expect(sql(`UPDATE task SET status = 'OPEN' WHERE id = $1`, [task.id])).rejects.toThrow(/final/);
  });

  it("locks the estimate and audits every attempt to change it", async () => {
    const task = await tasks.createTask({ title: "Locked", estimateMinutes: 60 });
    await expect(tasks.updateTask(task.id, { title: "Locked", estimateMinutes: 600 })).rejects.toMatchObject({
      code: "estimate_locked",
    });
    const audits = await db.auditLog.findMany({ where: { entityId: task.id, action: "ESTIMATE_CHANGE_REJECTED" } });
    expect(audits).toHaveLength(1);
    expect(audits[0].after).toEqual({ estimateMinutes: 600 });

    // Title edits are fine; the same estimate is not a change.
    const edited = await tasks.updateTask(task.id, { title: "Renamed", description: "x", estimateMinutes: 60 });
    expect(edited).toMatchObject({ title: "Renamed", estimateMinutes: 60 });

    // The database refuses it too, even when the service layer is bypassed.
    await expect(sql(`UPDATE task SET estimate_minutes = 600 WHERE id = $1`, [task.id])).rejects.toThrow(/locked/);
    await expect(sql(`UPDATE task SET reward_coins = 99 WHERE id = $1`, [task.id])).rejects.toThrow(/locked/);
    expect((await db.task.findUniqueOrThrow({ where: { id: task.id } })).estimateMinutes).toBe(60);
  });

  it("guards the reward at the database level", async () => {
    const task = await tasks.createTask({ title: "Paid", estimateMinutes: 60 });
    await work(task.id, at("09:00"), 50);
    await tasks.completeTask(task.id);
    await expect(sql(`UPDATE task SET rewarded = false WHERE id = $1`, [task.id])).rejects.toThrow(/revoked/);
    await expect(sql(`UPDATE task SET status = 'OPEN' WHERE id = $1`, [task.id])).rejects.toThrow(/final/);
    // The ledger dedupe key blocks a second payment even if attempted directly.
    await expect(
      db.ledgerEntry.create({
        data: { day: new Date(), delta: 5, reason: "TASK_COMPLETED", dedupeKey: `task:${task.id}` },
      }),
    ).rejects.toThrow();
  });

  // -------------------------------------------------------------------------
  // Leisure
  // -------------------------------------------------------------------------

  async function leisureRows(entryId: string) {
    const rows = await db.ledgerEntry.findMany({ where: { reason: "LEISURE", sourceId: entryId }, orderBy: { id: "asc" } });
    return rows.map((r) => Number(r.delta));
  }

  it("deducts coins server-side as time passes and settles the rest on stop", async () => {
    await setBalance(20);
    setNow(at("18:00"));
    const { entryId, balance, minutesPerCoin } = await timer.startLeisure();
    expect(balance).toBe(20);
    expect(minutesPerCoin).toBe(2);

    setNow(at("18:00") + 6.5 * MIN);
    expect(await timer.settleActiveLeisure()).toBe(3);
    // Settling again for the same time charges nothing.
    expect(await timer.settleActiveLeisure()).toBe(0);
    expect(await ledger.getBalance()).toBe(17);

    setNow(at("18:00") + 9 * MIN);
    await timer.stopTimer();
    expect(await leisureRows(entryId)).toEqual([-3, -1.5]);
    expect(await ledger.getBalance()).toBe(15.5);
    expect(await timer.settleActiveLeisure()).toBe(0);
  });

  it("goes into coin debt when leisure continues past zero", async () => {
    await setBalance(2);
    setNow(at("20:00"));
    const { entryId } = await timer.startLeisure();
    expect(await timer.leisureBaseBalance(entryId)).toBe(2);

    setNow(at("20:10"));
    await timer.settleActiveLeisure();
    expect(await ledger.getBalance()).toBe(-3);
    // The live base is unchanged by settlement.
    expect(await timer.leisureBaseBalance(entryId)).toBe(2);

    setNow(at("20:15"));
    await timer.stopTimer();
    expect(await ledger.getBalance()).toBe(-5.5);
    const totals = await ledger.getDayTotals(day);
    expect(totals.spent).toBeGreaterThanOrEqual(7.5);
  });

  it("follows the one-active-timer rule", async () => {
    await setBalance(50);
    setNow(at("09:00"));
    await timer.startFocus({});
    await expect(timer.startLeisure()).rejects.toMatchObject({ code: "session_needs_summary" });
    setNow(at("09:50"));
    await timer.finishFocus({ summary: "done", noSocialMedia: false });

    // Starting leisure ends the running break.
    setNow(at("09:55"));
    const { entryId } = await timer.startLeisure();
    const brk = await db.timeEntry.findFirstOrThrow({ where: { category: "BREAK", startedAt: new Date(at("09:50")) } });
    expect(brk.endedAt!.getTime()).toBe(at("09:55"));
    await expect(timer.startLeisure()).rejects.toMatchObject({ code: "leisure_running" });

    // Starting a focus session ends leisure and settles its cost.
    setNow(at("10:05"));
    await timer.startFocus({});
    const leisure = await db.timeEntry.findUniqueOrThrow({ where: { id: entryId } });
    expect(leisure.endedAt!.getTime()).toBe(at("10:05"));
    expect(await leisureRows(entryId)).toEqual([-5]);
  });

  it("closes leisure when going to sleep", async () => {
    await setBalance(10);
    setNow(at("22:00"));
    const { entryId } = await timer.startLeisure();
    setNow(at("22:04"));
    await timer.goToSleep();
    expect(await leisureRows(entryId)).toEqual([-2]);
    expect((await timer.getActiveEntry())?.category).toBe("SLEEP");
  });

  it("shows one display row per leisure session while keeping every ledger row", async () => {
    await setBalance(100);
    setNow(at("14:00"));
    const { entryId } = await timer.startLeisure();
    for (let m = 1; m <= 4; m++) {
      setNow(at("14:00", m));
      await timer.settleActiveLeisure();
    }
    setNow(at("14:05") + 30_000);
    await timer.stopTimer();
    expect(await leisureRows(entryId)).toEqual([-0.5, -0.5, -0.5, -0.5, -0.75]);

    const { groups, total } = await ledger.listLedgerGroups(1, 30);
    const mine = groups.filter((g) => g.kind === "leisure" && g.entryId === entryId);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ total: -2.75, minutes: 5.5, running: false });
    expect(mine[0].kind === "leisure" && mine[0].rows).toHaveLength(5);
    // Pagination counts display rows, not ledger rows.
    const rawCount = await db.ledgerEntry.count();
    const leisureSessions = await db.ledgerEntry.groupBy({ by: ["sourceId"], where: { reason: "LEISURE", sourceType: "TimeEntry" } });
    const leisureRowCount = await db.ledgerEntry.count({ where: { reason: "LEISURE", sourceType: "TimeEntry" } });
    expect(total).toBe(rawCount - leisureRowCount + leisureSessions.length);

    const today = await ledger.listDayLedgerGroups(day, at("15:00"));
    expect(today.filter((g) => g.kind === "leisure" && g.entryId === entryId)).toHaveLength(1);
  });

  it("asks 'still on leisure?' after the configured time and records confirmations", async () => {
    const dayService = await import("@/server/day");
    await setBalance(500);
    setNow(at("10:00"));
    const { entryId } = await timer.startLeisure();
    expect((await dayService.getActiveTimerDTO())?.leisure?.checkAt).toBe(at("13:00"));

    setNow(at("13:10"));
    await timer.confirmLeisure();
    const confirmations = await db.auditLog.findMany({ where: { action: "LEISURE_CONFIRMED", entityId: entryId } });
    expect(confirmations).toHaveLength(1);
    expect((await dayService.getActiveTimerDTO())?.leisure?.checkAt).toBe(at("16:10"));

    // Never auto-stopped: it is still running and charging after the check.
    setNow(at("17:00"));
    await timer.settleActiveLeisure();
    expect((await timer.getActiveEntry())?.id).toBe(entryId);
    expect(await ledger.getBalance()).toBe(500 - 210);

    await timer.stopTimer();
    await expect(timer.confirmLeisure()).rejects.toMatchObject({ code: "no_active_timer" });
  });
});
