import "server-only";
import { pushConfig } from "@/lib/env";
import { purgePushDeliveries, runPushTick } from "@/server/push";

const TICK_MS = 15_000;
const PURGE_EVERY_MS = 3600_000;
const globalForPush = globalThis as unknown as { sekkePushScheduler?: ReturnType<typeof setInterval> };

/**
 * Sends background notifications for timer events while no tab is open. Every 15 s it checks
 * the running timer; when the next event is closer than that, a one-off timeout fires at its
 * exact time. Each event is claimed in the database before sending, so overlapping ticks or a
 * restart never send it twice.
 */
export function startPushScheduler() {
  if (globalForPush.sekkePushScheduler || !process.env.DATABASE_URL) return;
  let config;
  try {
    config = pushConfig();
  } catch (err) {
    console.error("[push] Invalid VAPID configuration; background notifications are off", err);
    return;
  }
  if (!config) {
    console.info("[push] VAPID keys not set; background notifications are off");
    return;
  }

  let busy = false;
  let precise: ReturnType<typeof setTimeout> | undefined;
  let lastPurge = 0;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      const now = Date.now();
      const { nextAt } = await runPushTick(now);
      if (now - lastPurge > PURGE_EVERY_MS) {
        lastPurge = now;
        await purgePushDeliveries(now);
      }
      clearTimeout(precise);
      if (nextAt !== null && nextAt - Date.now() < TICK_MS) {
        precise = setTimeout(() => void tick(), Math.max(0, nextAt - Date.now()) + 250);
        precise.unref?.();
      }
    } catch (err) {
      console.error("[push] Scheduler tick failed", err);
    } finally {
      busy = false;
    }
  };
  globalForPush.sekkePushScheduler = setInterval(() => void tick(), TICK_MS);
  globalForPush.sekkePushScheduler.unref?.();
  console.info("[push] Scheduler started");
}
