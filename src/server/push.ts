import "server-only";
import { sendNotification, setVapidDetails } from "web-push";
import { z } from "zod";
import { getDb, type DbOrTx } from "@/lib/db";
import { pushConfig } from "@/lib/env";
import { TEST_NOTIFICATION, type NotificationPayload } from "@/lib/notifications";
import { duePushEvents, isAllowedPushEndpoint, nextPushAt, pushEventsFor } from "@/lib/rules/push";
import { dayKeyOf } from "@/lib/time";
import { writeAudit } from "@/server/audit";
import { getActiveTimerDTO } from "@/server/day";
import { getSettings } from "@/server/settings";

// ---------------------------------------------------------------------------
// Subscriptions
// ---------------------------------------------------------------------------

const base64url = z.string().regex(/^[A-Za-z0-9_-]+={0,2}$/);

/** The browser's PushSubscription.toJSON() shape. */
export const subscriptionSchema = z.object({
  endpoint: z.string().refine(isAllowedPushEndpoint, "invalid endpoint"),
  keys: z.object({ p256dh: base64url.min(40).max(200), auth: base64url.min(8).max(64) }),
});
export type SubscriptionInput = z.infer<typeof subscriptionSchema>;

/** What the audit log records about a subscription: never the endpoint path or the keys. */
function auditView(row: { id: string; endpoint: string; userAgent: string | null }) {
  return { id: row.id, pushService: new URL(row.endpoint).host, userAgent: row.userAgent };
}

export async function savePushSubscription(input: SubscriptionInput, userAgent: string | null, db = getDb()) {
  return db.$transaction(async (tx) => {
    const existing = await tx.pushSubscription.findUnique({ where: { endpoint: input.endpoint } });
    const data = { p256dh: input.keys.p256dh, auth: input.keys.auth, userAgent: userAgent?.slice(0, 300) ?? null };
    if (existing) {
      const row = await tx.pushSubscription.update({ where: { id: existing.id }, data: { ...data, failureCount: 0 } });
      if (existing.p256dh !== row.p256dh || existing.auth !== row.auth) {
        await writeAudit(tx, { action: "UPDATE", entityType: "PushSubscription", entityId: row.id, before: auditView(existing), after: auditView(row) });
      }
      return row;
    }
    const row = await tx.pushSubscription.create({ data: { endpoint: input.endpoint, ...data } });
    await writeAudit(tx, { action: "CREATE", entityType: "PushSubscription", entityId: row.id, after: auditView(row) });
    console.info(`[push] Subscription ${row.id} added (${new URL(row.endpoint).host})`);
    return row;
  });
}

export async function deletePushSubscription(endpoint: string, reason: "user" | "expired" = "user", db: DbOrTx = getDb()) {
  const row = await db.pushSubscription.findUnique({ where: { endpoint } });
  if (!row) return false;
  await db.pushSubscription.delete({ where: { id: row.id } });
  await writeAudit(db, { action: "DELETE", entityType: "PushSubscription", entityId: row.id, before: auditView(row), meta: { reason } });
  console.info(`[push] Subscription ${row.id} removed (${reason})`);
  return true;
}

export async function hasPushSubscription(endpoint: string) {
  return (await getDb().pushSubscription.count({ where: { endpoint } })) > 0;
}

// ---------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------

type Target = { endpoint: string; keys: { p256dh: string; auth: string } };
export type PushSender = (target: Target, body: string, options: { TTL: number; urgency: "high" }) => Promise<unknown>;

let vapidReady = false;
const defaultSender: PushSender = (target, body, options) => {
  const config = pushConfig();
  if (!config) throw new Error("Web Push is not configured");
  if (!vapidReady) {
    setVapidDetails(config.subject, config.publicKey, config.privateKey);
    vapidReady = true;
  }
  return sendNotification(target, body, options);
};
let sender: PushSender = defaultSender;

/** Replace the transport (tests only). Pass null to restore the real one. */
export function setPushSender(s: PushSender | null) {
  sender = s ?? defaultSender;
}

// Timer alerts are pointless after a few minutes; push services drop them if undeliverable.
const TTL_SECONDS = 10 * 60;

function statusOf(err: unknown): number | null {
  const code = (err as { statusCode?: unknown })?.statusCode;
  return typeof code === "number" ? code : null;
}

/**
 * Send a notification to every stored subscription (or one endpoint). Subscriptions the push
 * service reports as gone (404/410) are removed.
 */
export async function sendPush(payload: NotificationPayload, options: { endpoint?: string } = {}, db: DbOrTx = getDb()) {
  const subs = await db.pushSubscription.findMany({ where: options.endpoint ? { endpoint: options.endpoint } : undefined });
  const body = JSON.stringify(payload);
  let delivered = 0;
  let failed = 0;
  for (const s of subs) {
    try {
      await sender({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, { TTL: TTL_SECONDS, urgency: "high" });
      delivered++;
      await db.pushSubscription.update({ where: { id: s.id }, data: { lastSuccessAt: new Date(), failureCount: 0 } });
    } catch (err) {
      failed++;
      const status = statusOf(err);
      if (status === 404 || status === 410) {
        await deletePushSubscription(s.endpoint, "expired", db);
      } else {
        await db.pushSubscription.update({ where: { id: s.id }, data: { failureCount: { increment: 1 } } });
        // The endpoint is a capability URL; log only the push service host.
        console.warn(`[push] Delivery to ${new URL(s.endpoint).host} failed (${status ?? (err as Error)?.message ?? "error"})`);
      }
    }
  }
  return { delivered, failed, total: subs.length };
}

export async function sendTestPush(endpoint: string) {
  return sendPush({ ...TEST_NOTIFICATION, tag: `test-${Date.now()}` }, { endpoint });
}

// ---------------------------------------------------------------------------
// Scheduling
// ---------------------------------------------------------------------------

/**
 * One scheduler pass: work out which notifications the running timer calls for, claim each due
 * one in push_delivery (so it is sent once, even across restarts or parallel ticks) and send it.
 * Returns the keys sent and when the next event falls due.
 */
export async function runPushTick(now: number = Date.now(), db: DbOrTx = getDb()) {
  const sent: string[] = [];
  if ((await db.pushSubscription.count()) === 0) return { sent, nextAt: null };
  const active = await getActiveTimerDTO();
  if (!active) return { sent, nextAt: null };
  const settings = await getSettings(dayKeyOf(active.startedAt), db);
  const events = pushEventsFor(active, settings.breakMaxMinutes);
  for (const e of duePushEvents(events, now)) {
    const claimed = await db.$executeRaw`
      INSERT INTO push_delivery (key, kind, due_at) VALUES (${e.key}, ${e.kind}, ${new Date(e.at)})
      ON CONFLICT (key) DO NOTHING`;
    if (claimed === 0) continue;
    const result = await sendPush(e.payload, {}, db);
    await db.pushDelivery.update({ where: { key: e.key }, data: { delivered: result.delivered } });
    console.info(`[push] Sent ${e.kind} to ${result.delivered}/${result.total} device(s)`);
    sent.push(e.key);
  }
  return { sent, nextAt: nextPushAt(events, now) };
}

/** Drop delivery records older than 30 days (they only guard recent events). */
export async function purgePushDeliveries(now: number = Date.now(), db: DbOrTx = getDb()) {
  const { count } = await db.pushDelivery.deleteMany({ where: { sentAt: { lt: new Date(now - 30 * 24 * 3600_000) } } });
  return count;
}
