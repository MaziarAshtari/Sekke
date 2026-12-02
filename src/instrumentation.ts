/**
 * Runs once per server start. Starts the leisure ticker that deducts coins from the ledger
 * while a LEISURE timer runs, and the Web Push scheduler that sends timer notifications,
 * both even when no browser is open.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startLeisureTicker } = await import("@/server/leisure-ticker");
  startLeisureTicker();
  const { startPushScheduler } = await import("@/server/push-scheduler");
  startPushScheduler();
}
