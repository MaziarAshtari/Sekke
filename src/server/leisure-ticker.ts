import "server-only";
import { settleActiveLeisure } from "@/server/timer";

const TICK_MS = 30_000;
const globalForTicker = globalThis as unknown as { sekkeLeisureTicker?: ReturnType<typeof setInterval> };

/** Settle the running leisure timer every 30 s (whole minutes are charged). Idempotent. */
export function startLeisureTicker() {
  if (globalForTicker.sekkeLeisureTicker || !process.env.DATABASE_URL) return;
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      const charged = await settleActiveLeisure();
      if (charged > 0) console.info(`[leisure] Charged ${charged} coins`);
    } catch (err) {
      console.error("[leisure] Settlement failed", err);
    } finally {
      busy = false;
    }
  };
  globalForTicker.sekkeLeisureTicker = setInterval(tick, TICK_MS);
  globalForTicker.sekkeLeisureTicker.unref?.();
  console.info("[leisure] Ticker started");
}
