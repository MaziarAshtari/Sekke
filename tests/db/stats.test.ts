/**
 * Statistics aggregation against a real (migrated) database: midnight splitting, range
 * clipping, the running timer, ledger series, top tasks, the heatmap and the span index.
 * Runs only when TEST_DATABASE_URL is set.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { instantAt } from "@/lib/rules/coins";
import { jalaliParts } from "@/lib/jalali";
import { addDays } from "@/lib/time";
import type { TimeCategory } from "@/generated/prisma/enums";

const url = process.env.TEST_DATABASE_URL;
const BASE_DAY = addDays("2100-01-01", Math.floor(Math.random() * 300_000));

type Stats = typeof import("@/server/stats");
type Ledger = typeof import("@/server/ledger");

describe.skipIf(!url)("statistics aggregation", () => {
  let stats: Stats;
  let ledger: Ledger;
  let db: ReturnType<typeof import("@/lib/db")["getDb"]>;
  let client: pg.Client;
  let dayIndex = 0;
  let day: string;
  const at = (hhmm: string, d = day) => instantAt(d, hhmm);
  const setNow = (ms: number) => vi.setSystemTime(new Date(ms));

  async function entry(category: TimeCategory, start: number, end: number | null, extra: Record<string, unknown> = {}) {
    return db.timeEntry.create({
      data: { category, source: "TIMER", startedAt: new Date(start), endedAt: end === null ? null : new Date(end), ...extra },
    });
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.SESSION_SECRET ??= "test-only-session-secret-0123456789abcdef";
    vi.useFakeTimers({ toFake: ["Date"] });
    stats = await import("@/server/stats");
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
    dayIndex += 5;
    await db.timeEntry.deleteMany({});
    setNow(at("12:00", addDays(day, 3)));
  });

  it("splits an entry crossing midnight between both days", async () => {
    await entry("SLEEP", at("23:00"), at("07:00", addDays(day, 1)));
    const byDay = await stats.categoryMinutesByDay({ from: day, to: addDays(day, 1) }, Date.now());
    expect(byDay.get(day)?.SLEEP).toBeCloseTo(60, 6);
    expect(byDay.get(addDays(day, 1))?.SLEEP).toBeCloseTo(420, 6);
  });

  it("clips entries to the range and ignores deleted ones", async () => {
    await entry("SLEEP", at("23:00"), at("07:00", addDays(day, 1)));
    await entry("WASTE", at("09:00", addDays(day, 1)), at("09:30", addDays(day, 1)), { deletedAt: new Date() });
    await entry("WORK", at("10:00", addDays(day, 2)), at("10:50", addDays(day, 2)));
    const byDay = await stats.categoryMinutesByDay({ from: addDays(day, 1), to: addDays(day, 1) }, Date.now());
    expect([...byDay.keys()]).toEqual([addDays(day, 1)]);
    expect(byDay.get(addDays(day, 1))).toEqual({ SLEEP: 420 });
  });

  it("adds the running break as BREAK then WASTE across midnight", async () => {
    await entry("BREAK", at("23:50"), null);
    setNow(at("00:20", addDays(day, 1)));
    const byDay = await stats.categoryMinutesByDay({ from: day, to: addDays(day, 1) }, Date.now());
    expect(byDay.get(day)?.BREAK).toBeCloseTo(10, 6);
    expect(byDay.get(addDays(day, 1))?.BREAK).toBeCloseTo(5, 6);
    expect(byDay.get(addDays(day, 1))?.WASTE).toBeCloseTo(15, 6);
  });

  it("filters by category", async () => {
    await entry("WORK", at("08:00"), at("08:50"));
    await entry("BREAK", at("08:50"), at("09:00"));
    const byDay = await stats.categoryMinutesByDay({ from: day, to: day }, Date.now(), { categories: ["WORK"] });
    expect(byDay.get(day)).toEqual({ WORK: 50 });
  });

  it("sums earned and spent coins per day and the opening balance", async () => {
    const d2 = addDays(day, 1);
    await ledger.appendLedger(db, { day, delta: 10, reason: "CORRECTION", note: "stats test" });
    await ledger.appendLedger(db, { day, delta: -4, reason: "CORRECTION", note: "stats test" });
    await ledger.appendLedger(db, { day: d2, delta: 2.5, reason: "CORRECTION", note: "stats test" });
    const totals = await stats.coinTotalsByDay({ from: day, to: d2 });
    expect(totals.get(day)).toEqual({ earned: 10, spent: 4 });
    expect(totals.get(d2)).toEqual({ earned: 2.5, spent: 0 });
    const before = await stats.balanceBefore(day);
    const after = await stats.balanceBefore(addDays(day, 2));
    expect(after - before).toBeCloseTo(8.5, 6);
  });

  it("ranks tasks by linked work inside the range, including a running session", async () => {
    const a = await db.task.create({ data: { title: "stats A", estimateMinutes: 120, rewardCoins: 10, minWorkRatio: 0.5 } });
    const b = await db.task.create({ data: { title: "stats B", estimateMinutes: 60, rewardCoins: 5, minWorkRatio: 0.5 } });
    // Crosses the start of the range: only the 20 minutes after midnight count.
    await entry("WORK", at("23:40", addDays(day, -1)), at("00:20"), { taskId: a.id, plannedMinutes: 50 });
    await entry("WORK", at("10:00"), at("10:50"), { taskId: b.id, plannedMinutes: 50 });
    // Running for 70 minutes but capped at its planned 50.
    await entry("WORK", at("14:00"), null, { taskId: a.id, plannedMinutes: 50 });
    setNow(at("15:10"));
    const top = await stats.topTasks({ from: day, to: day }, Date.now());
    expect(top.map((t) => [t.title, Math.round(t.minutes)])).toEqual([
      ["stats A", 70],
      ["stats B", 50],
    ]);
  });

  it("builds the yearly heatmap from WORK minutes split at midnight", async () => {
    await entry("WORK", at("23:30"), at("00:20", addDays(day, 1)), { plannedMinutes: 50 });
    const year = jalaliParts(day).year;
    const heatmap = await stats.getYearHeatmap(year, Date.now());
    const cells = heatmap.weeks.flat().filter((c) => c !== null);
    expect(cells.find((c) => c.day === day)?.minutes).toBeCloseTo(30, 6);
    expect(cells.find((c) => c.day === addDays(day, 1))?.minutes).toBeCloseTo(20, 6);
    expect(heatmap.weeks.every((w) => w.length === 7)).toBe(true);
  });

  it("counts qualifying sessions per start day and the summary compares weeks", async () => {
    await entry("WORK", at("08:00"), at("08:50"), { noSocialMedia: true });
    await entry("WORK", at("09:00"), at("09:20"), { noSocialMedia: true });
    await entry("WORK", at("23:40"), at("00:30", addDays(day, 1)), { noSocialMedia: false });
    const data = await stats.getRangeStats({ kind: "custom", offset: 0, from: day, to: addDays(day, 1) }, Date.now());
    expect(data.sessions).toEqual([
      { day, sessions: 2, noSocialMedia: 1 },
      { day: addDays(day, 1), sessions: 0, noSocialMedia: 0 },
    ]);
    const hours = data.hours.find((h) => h.day === day)!;
    expect(hours.minutes.WORK).toBeCloseTo(50 + 20 + 20, 6);
    expect(hours.minutes.UNLOGGED).toBeCloseTo(1440 - 90, 6);
  });

  it("uses the span index for overlap queries", async () => {
    await client.query("BEGIN");
    try {
      await client.query("SET LOCAL enable_seqscan = off");
      const plan = await client.query(
        `EXPLAIN SELECT 1 FROM time_entry WHERE deleted_at IS NULL
           AND tstzrange(started_at, GREATEST(started_at, COALESCE(ended_at, 'infinity'::timestamptz)), '[)')
               && tstzrange(now() - interval '1 day', now(), '[)')`,
      );
      expect(plan.rows.map((r) => r["QUERY PLAN"]).join("\n")).toContain("time_entry_span_idx");
    } finally {
      await client.query("ROLLBACK");
    }
  });
});
