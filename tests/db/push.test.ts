/**
 * Web Push scheduling against a real (migrated) database, with the push transport replaced
 * by a recorder. Runs only when TEST_DATABASE_URL is set.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { instantAt } from "@/lib/rules/coins";
import { addDays } from "@/lib/time";

const url = process.env.TEST_DATABASE_URL;
const MIN = 60_000;
const BASE_DAY = addDays("2100-01-01", Math.floor(Math.random() * 300_000));

type Push = typeof import("@/server/push");
type Timer = typeof import("@/server/timer");
type Ledger = typeof import("@/server/ledger");

const ENDPOINT_A = "https://push.example.com/send/device-a";
const ENDPOINT_B = "https://push.example.com/send/device-b";
const KEYS = { p256dh: "B".repeat(87), auth: "A".repeat(22) };

describe.skipIf(!url)("push scheduling", () => {
  let push: Push;
  let timer: Timer;
  let ledger: Ledger;
  let db: ReturnType<typeof import("@/lib/db")["getDb"]>;
  let dayIndex = 0;
  let day: string;
  let sent: { endpoint: string; body: { title: string; tag: string } }[];
  let failFor: Map<string, number>;
  const at = (hhmm: string, plusMinutes = 0) => instantAt(day, hhmm) + plusMinutes * MIN;
  const setNow = (ms: number) => vi.setSystemTime(new Date(ms));
  const tick = () => push.runPushTick(Date.now());

  async function setBalance(target: number) {
    const current = await ledger.getBalance();
    await ledger.appendLedger(db, { delta: target - current, reason: "CORRECTION", note: "push test balance" });
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.SESSION_SECRET ??= "test-only-session-secret-0123456789abcdef";
    vi.useFakeTimers({ toFake: ["Date"] });
    push = await import("@/server/push");
    timer = await import("@/server/timer");
    ledger = await import("@/server/ledger");
    db = (await import("@/lib/db")).getDb();
    push.setPushSender(async (target, body) => {
      const status = failFor.get(target.endpoint);
      if (status) throw Object.assign(new Error(`HTTP ${status}`), { statusCode: status });
      sent.push({ endpoint: target.endpoint, body: JSON.parse(body) });
    });
  });

  afterAll(async () => {
    push?.setPushSender(null);
    vi.useRealTimers();
    await db?.timeEntry.deleteMany({});
    await db?.pushSubscription.deleteMany({});
    await db?.pushDelivery.deleteMany({});
    await db?.$disconnect();
  });

  beforeEach(async () => {
    day = addDays(BASE_DAY, dayIndex);
    dayIndex += 3;
    sent = [];
    failFor = new Map();
    await db.timeEntry.deleteMany({});
    await db.pushSubscription.deleteMany({});
    await db.pushDelivery.deleteMany({});
    await push.savePushSubscription({ endpoint: ENDPOINT_A, keys: KEYS }, "test-agent");
    setNow(at("08:00"));
  });

  it("sends the session end once, at the planned end", async () => {
    await timer.startFocus({});
    setNow(at("08:00", 49));
    expect((await tick()).sent).toEqual([]);
    setNow(at("08:00", 50));
    const first = await tick();
    expect(first.sent).toHaveLength(1);
    expect(sent).toHaveLength(1);
    expect(sent[0].body.tag).toMatch(/^session-/);
    // Later ticks (or a restarted server) do not send it again.
    setNow(at("08:00", 51));
    expect((await tick()).sent).toEqual([]);
    expect(sent).toHaveLength(1);
  });

  it("reports the next due time so the scheduler can fire precisely", async () => {
    await timer.startFocus({});
    setNow(at("08:10"));
    expect((await tick()).nextAt).toBe(at("08:00", 50));
  });

  it("sends the break end after the maximum break length", async () => {
    await timer.startFocus({});
    setNow(at("08:00", 50));
    await timer.finishFocus({ summary: "push test", noSocialMedia: true });
    sent = [];
    await db.pushDelivery.deleteMany({});
    setNow(at("08:00", 64));
    expect((await tick()).sent).toEqual([]);
    setNow(at("08:00", 65));
    expect((await tick()).sent).toEqual([expect.stringMatching(/^break-end:/)]);
    expect(sent[0].body.tag).toMatch(/^break-/);
  });

  it("skips events that are already stale when first noticed", async () => {
    await timer.startFocus({});
    setNow(at("08:00", 50 + 6));
    expect((await tick()).sent).toEqual([]);
    expect(sent).toEqual([]);
  });

  it("sends the leisure zero-balance alert and each leisure check", async () => {
    await setBalance(10);
    await timer.startLeisure();
    // 10 coins x 2 minutes = 20 minutes of leisure.
    setNow(at("08:20"));
    expect((await tick()).sent).toEqual([expect.stringMatching(/^leisure-zero:/)]);
    setNow(at("11:00"));
    expect((await tick()).sent).toEqual([expect.stringMatching(/^leisure-check:/)]);
    expect(sent.map((s) => s.body.tag)).toEqual([expect.stringMatching(/^leisure-/), expect.stringMatching(/^leisure-check-/)]);
    // Confirming moves the next check 3 hours ahead, which is a new event.
    await timer.confirmLeisure();
    setNow(at("13:59"));
    expect((await tick()).sent).toEqual([]);
    setNow(at("14:00"));
    expect((await tick()).sent).toEqual([expect.stringMatching(/^leisure-check:/)]);
    await timer.stopTimer();
  });

  it("delivers to every device and removes subscriptions the push service reports as gone", async () => {
    await push.savePushSubscription({ endpoint: ENDPOINT_B, keys: KEYS }, "second device");
    failFor.set(ENDPOINT_B, 410);
    await timer.startFocus({});
    setNow(at("08:00", 50));
    await tick();
    expect(sent.map((s) => s.endpoint)).toEqual([ENDPOINT_A]);
    expect(await db.pushSubscription.count({ where: { endpoint: ENDPOINT_B } })).toBe(0);
    const delivery = await db.pushDelivery.findFirstOrThrow({ where: { kind: "session-end" } });
    expect(delivery.delivered).toBe(1);
    const audit = await db.auditLog.findFirst({ where: { entityType: "PushSubscription", action: "DELETE" }, orderBy: { id: "desc" } });
    expect(audit?.meta).toMatchObject({ reason: "expired" });
  });

  it("keeps a subscription after a temporary failure and counts it", async () => {
    failFor.set(ENDPOINT_A, 500);
    await timer.startFocus({});
    setNow(at("08:00", 50));
    await tick();
    const sub = await db.pushSubscription.findUniqueOrThrow({ where: { endpoint: ENDPOINT_A } });
    expect(sub.failureCount).toBe(1);
  });

  it("does nothing without subscriptions", async () => {
    await db.pushSubscription.deleteMany({});
    await timer.startFocus({});
    setNow(at("08:00", 50));
    expect(await tick()).toEqual({ sent: [], nextAt: null });
    expect(await db.pushDelivery.count()).toBe(0);
  });

  it("sends a test notification only to the requested device and audits subscriptions without keys", async () => {
    await push.savePushSubscription({ endpoint: ENDPOINT_B, keys: KEYS }, "second device");
    const res = await push.sendTestPush(ENDPOINT_B);
    expect(res).toMatchObject({ delivered: 1, total: 1 });
    expect(sent.map((s) => s.endpoint)).toEqual([ENDPOINT_B]);
    const audit = await db.auditLog.findFirst({ where: { entityType: "PushSubscription", action: "CREATE" }, orderBy: { id: "desc" } });
    expect(JSON.stringify(audit?.after)).not.toContain("device-b");
    expect(JSON.stringify(audit?.after)).not.toContain(KEYS.auth);
  });
});
