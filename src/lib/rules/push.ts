/**
 * Which Web Push notifications the running timer calls for, and when. Pure, so the server
 * scheduler can be tested without a database or a push service.
 */
import { MINUTE } from "@/lib/rules/intervals";
import { leisureZeroAt } from "@/lib/rules/leisure";
import type { Category } from "@/lib/rules/timeline";
import { timerNotification, type NotificationPayload } from "@/lib/notifications";

export type PushKind = "session-end" | "break-end" | "leisure-zero" | "leisure-check";

export type PushEvent = {
  /** Unique per event; the scheduler sends each key at most once. */
  key: string;
  kind: PushKind;
  at: number;
  payload: NotificationPayload;
};

export type PushTimerState = {
  id: string;
  category: Category;
  startedAt: number;
  plannedEnd: number | null;
  leisure: { baseBalance: number; minutesPerCoin: number; checkAt: number } | null;
};

/** Events older than this when first noticed (e.g. after the server was down) are dropped. */
export const PUSH_STALE_MS = 5 * MINUTE;

/**
 * Notifications for the running timer:
 * - focus session: when the planned length is reached
 * - break: when it reaches `breakMaxMinutes` (from then on it is recorded as waste)
 * - leisure: when the live balance reaches zero (not if it started at or below zero, as in
 *   the app) and at every "still on leisure?" check; a confirmation moves `checkAt`, which
 *   gives the next check a new key
 */
export function pushEventsFor(active: PushTimerState | null, breakMaxMinutes: number): PushEvent[] {
  if (!active) return [];
  const events: PushEvent[] = [];
  if (active.category === "WORK" && active.plannedEnd !== null) {
    events.push({ key: `session-end:${active.id}`, kind: "session-end", at: active.plannedEnd, payload: timerNotification("session", active.id) });
  } else if (active.category === "BREAK") {
    events.push({
      key: `break-end:${active.id}`,
      kind: "break-end",
      at: active.startedAt + breakMaxMinutes * MINUTE,
      payload: timerNotification("break", active.id),
    });
  } else if (active.category === "LEISURE" && active.leisure) {
    const zeroAt = leisureZeroAt({ ...active.leisure, startedAt: active.startedAt });
    if (zeroAt !== null) {
      events.push({ key: `leisure-zero:${active.id}`, kind: "leisure-zero", at: zeroAt, payload: timerNotification("leisure", active.id) });
    }
    const checkAt = active.leisure.checkAt;
    events.push({
      key: `leisure-check:${active.id}:${checkAt}`,
      kind: "leisure-check",
      at: checkAt,
      payload: timerNotification("leisure-check", active.id, (checkAt - active.startedAt) / MINUTE),
    });
  }
  return events;
}

/** Events that are due now and not stale. */
export function duePushEvents(events: PushEvent[], now: number): PushEvent[] {
  return events.filter((e) => e.at <= now && now - e.at <= PUSH_STALE_MS);
}

/** When the next event falls due, or null. */
export function nextPushAt(events: PushEvent[], now: number): number | null {
  const upcoming = events.filter((e) => e.at > now).map((e) => e.at);
  return upcoming.length ? Math.min(...upcoming) : null;
}

/**
 * Push endpoints are URLs chosen by the browser's push service. The server only posts to
 * public HTTPS hosts on the default port, never to IP literals or localhost, so a stored
 * subscription cannot be used to reach internal services.
 */
export function isAllowedPushEndpoint(value: string): boolean {
  if (value.length > 2048) return false;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.port !== "" || url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return false;
  if (/^\d+(\.\d+){3}$/.test(host) || host.startsWith("[") || host.includes(":")) return false;
  return host.includes(".");
}
