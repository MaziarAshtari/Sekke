"use client";

/**
 * Browser side of the PWA: service worker registration and the Web Push subscription.
 * A localStorage flag remembers that this device receives server pushes, so the in-tab
 * alerts skip their own notification (the sound still plays) instead of showing it twice.
 */

const PUSH_FLAG = "sekke-push-enabled";

export function pushSupported(): boolean {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

export function registerServiceWorker() {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch((err) => {
    console.warn("[pwa] Service worker registration failed", err);
  });
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration("/");
  return (await reg?.pushManager.getSubscription()) ?? null;
}

function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4);
  const raw = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** Subscribe this browser with the server's VAPID public key (reusing a matching subscription). */
export async function subscribePush(publicKey: string): Promise<PushSubscription> {
  const reg = await navigator.serviceWorker.ready;
  const key = base64UrlToBytes(publicKey);
  const existing = await reg.pushManager.getSubscription();
  if (existing) {
    const current = existing.options.applicationServerKey;
    const same = current && new Uint8Array(current).every((b, i) => b === key[i]) && current.byteLength === key.length;
    if (same) return existing;
    // Keys were rotated on the server: the old subscription can no longer be used.
    await existing.unsubscribe();
  }
  return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
}

export type SerializedSubscription = { endpoint: string; keys: { p256dh: string; auth: string } };

export function serialize(sub: PushSubscription): SerializedSubscription {
  const json = sub.toJSON();
  return { endpoint: json.endpoint ?? sub.endpoint, keys: { p256dh: json.keys?.p256dh ?? "", auth: json.keys?.auth ?? "" } };
}

export function setPushFlag(on: boolean) {
  try {
    if (on) localStorage.setItem(PUSH_FLAG, "1");
    else localStorage.removeItem(PUSH_FLAG);
  } catch {
    // Storage unavailable (private mode): alerts fall back to in-tab notifications.
  }
}

export function pushFlag(): boolean {
  try {
    return localStorage.getItem(PUSH_FLAG) === "1";
  } catch {
    return false;
  }
}
