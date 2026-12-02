import { afterEach, describe, expect, it, vi } from "vitest";
import { duePushEvents, isAllowedPushEndpoint, nextPushAt, PUSH_STALE_MS, pushEventsFor, type PushTimerState } from "@/lib/rules/push";

const MIN = 60_000;
const T0 = Date.UTC(2026, 0, 10, 8, 0);

function timer(over: Partial<PushTimerState>): PushTimerState {
  return { id: "e1", category: "WORK", startedAt: T0, plannedEnd: null, leisure: null, ...over };
}

describe("push events", () => {
  it("has nothing to send without a running timer or for sleep", () => {
    expect(pushEventsFor(null, 15)).toEqual([]);
    expect(pushEventsFor(timer({ category: "SLEEP" }), 15)).toEqual([]);
  });

  it("schedules the end of a focus session at its planned end", () => {
    const [e] = pushEventsFor(timer({ plannedEnd: T0 + 50 * MIN }), 15);
    expect(e).toMatchObject({ key: "session-end:e1", kind: "session-end", at: T0 + 50 * MIN });
    expect(e.payload).toMatchObject({ tag: "session-e1", url: "/timer" });
  });

  it("schedules the end of a break at the maximum break length", () => {
    const [e] = pushEventsFor(timer({ category: "BREAK" }), 15);
    expect(e).toMatchObject({ key: "break-end:e1", at: T0 + 15 * MIN, payload: { tag: "break-e1" } });
  });

  it("schedules leisure zero-balance and the 3-hour check", () => {
    const events = pushEventsFor(
      timer({ category: "LEISURE", leisure: { baseBalance: 30, minutesPerCoin: 2, checkAt: T0 + 180 * MIN } }),
      15,
    );
    expect(events.map((e) => [e.key, e.at])).toEqual([
      ["leisure-zero:e1", T0 + 60 * MIN],
      [`leisure-check:e1:${T0 + 180 * MIN}`, T0 + 180 * MIN],
    ]);
    expect(events[1].payload.body).toContain("۳ ساعت");
  });

  it("gives each confirmed leisure check a new key", () => {
    const first = pushEventsFor(timer({ category: "LEISURE", leisure: { baseBalance: 0, minutesPerCoin: 2, checkAt: T0 + 180 * MIN } }), 15);
    const next = pushEventsFor(timer({ category: "LEISURE", leisure: { baseBalance: 0, minutesPerCoin: 2, checkAt: T0 + 400 * MIN } }), 15);
    // Started with no coins: no zero-crossing alert, only the check.
    expect(first).toHaveLength(1);
    expect(first[0].key).not.toBe(next[0].key);
  });

  it("sends only due, non-stale events and reports the next one", () => {
    const events = pushEventsFor(
      timer({ category: "LEISURE", leisure: { baseBalance: 30, minutesPerCoin: 2, checkAt: T0 + 180 * MIN } }),
      15,
    );
    expect(duePushEvents(events, T0 + 59 * MIN)).toEqual([]);
    expect(nextPushAt(events, T0 + 59 * MIN)).toBe(T0 + 60 * MIN);
    expect(duePushEvents(events, T0 + 60 * MIN).map((e) => e.kind)).toEqual(["leisure-zero"]);
    expect(duePushEvents(events, T0 + 60 * MIN + PUSH_STALE_MS + 1)).toEqual([]);
    expect(nextPushAt(events, T0 + 61 * MIN)).toBe(T0 + 180 * MIN);
    expect(nextPushAt(events, T0 + 181 * MIN)).toBeNull();
  });
});

describe("push endpoints", () => {
  it("accepts public HTTPS push services", () => {
    expect(isAllowedPushEndpoint("https://fcm.googleapis.com/fcm/send/abc:def")).toBe(true);
    expect(isAllowedPushEndpoint("https://updates.push.services.mozilla.com/wpush/v2/gAAA")).toBe(true);
  });

  it("rejects anything that could reach internal hosts", () => {
    for (const bad of [
      "http://fcm.googleapis.com/x",
      "https://localhost/x",
      "https://127.0.0.1/x",
      "https://[::1]/x",
      "https://10.0.0.5/x",
      "https://db:5432/x",
      "https://app/x",
      "https://push.example.com:8443/x",
      "https://user:pass@push.example.com/x",
      "https://printer.local/x",
      "not a url",
    ]) {
      expect(isAllowedPushEndpoint(bad), bad).toBe(false);
    }
  });
});

describe("VAPID configuration", () => {
  const KEYS = {
    VAPID_PUBLIC_KEY: "BPvLgPGqt8ZuzGpIqs5NtJtAOr8sYBU9SgRwOhJvoeBVGcunVbMQRM7E8sWh4zD8o8PIjuk_t-n3PJfF6Pae-pM",
    VAPID_PRIVATE_KEY: "-BBTYVvWBT_NthuRi2lHHS_3w3yy05T_UZIzfMs46r4",
    VAPID_SUBJECT: "mailto:test@example.com",
  };

  async function load(vars: Record<string, string | undefined>) {
    vi.resetModules();
    for (const [k, v] of Object.entries(vars)) vi.stubEnv(k, v ?? "");
    return (await import("@/lib/env")).pushConfig();
  }

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("is enabled with a valid key pair", async () => {
    expect(await load(KEYS)).toEqual({ publicKey: KEYS.VAPID_PUBLIC_KEY, privateKey: KEYS.VAPID_PRIVATE_KEY, subject: KEYS.VAPID_SUBJECT });
  });

  it("is off when the keys are empty (as Docker Compose passes unset variables)", async () => {
    expect(await load({ VAPID_PUBLIC_KEY: "", VAPID_PRIVATE_KEY: "", VAPID_SUBJECT: "" })).toBeNull();
  });

  it("turns push off instead of failing when the keys are placeholders", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(
      await load({ VAPID_PUBLIC_KEY: "replace-with-generated-public-key", VAPID_PRIVATE_KEY: "replace-with-generated-private-key" }),
    ).toBeNull();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("Web Push disabled"));
    warn.mockRestore();
  });
});