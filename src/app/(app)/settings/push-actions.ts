"use server";

import { headers } from "next/headers";
import { pushConfig } from "@/lib/env";
import { isAllowedPushEndpoint } from "@/lib/rules/push";
import { requireSession } from "@/server/auth/session";
import { deletePushSubscription, hasPushSubscription, savePushSubscription, sendTestPush, subscriptionSchema } from "@/server/push";

export type PushActionResult = { ok: true } | { ok: false; error: string };

const NOT_CONFIGURED = "اعلان پس‌زمینه روی سرور تنظیم نشده است (کلیدهای VAPID).";

export async function savePushSubscriptionAction(input: unknown): Promise<PushActionResult> {
  await requireSession();
  if (!pushConfig()) return { ok: false, error: NOT_CONFIGURED };
  const parsed = subscriptionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "اشتراک اعلان نامعتبر است." };
  try {
    await savePushSubscription(parsed.data, (await headers()).get("user-agent"));
    return { ok: true };
  } catch (err) {
    console.error("[push] Saving subscription failed", err);
    return { ok: false, error: "ذخیرهٔ اشتراک اعلان ممکن نشد." };
  }
}

export async function deletePushSubscriptionAction(endpoint: string): Promise<PushActionResult> {
  await requireSession();
  if (typeof endpoint !== "string" || !isAllowedPushEndpoint(endpoint)) return { ok: false, error: "اشتراک نامعتبر است." };
  await deletePushSubscription(endpoint);
  return { ok: true };
}

/** Whether the server still has this device's subscription (it is removed when it expires). */
export async function checkPushSubscriptionAction(endpoint: string): Promise<boolean> {
  await requireSession();
  if (typeof endpoint !== "string" || !isAllowedPushEndpoint(endpoint)) return false;
  return hasPushSubscription(endpoint);
}

export async function sendTestPushAction(endpoint: string): Promise<PushActionResult> {
  await requireSession();
  if (!pushConfig()) return { ok: false, error: NOT_CONFIGURED };
  if (typeof endpoint !== "string" || !isAllowedPushEndpoint(endpoint)) return { ok: false, error: "اشتراک نامعتبر است." };
  const result = await sendTestPush(endpoint);
  if (result.total === 0) return { ok: false, error: "این دستگاه روی سرور ثبت نشده است؛ اعلان را خاموش و دوباره روشن کنید." };
  if (result.delivered === 0) return { ok: false, error: "سرویس اعلان مرورگر پیام را نپذیرفت." };
  return { ok: true };
}
