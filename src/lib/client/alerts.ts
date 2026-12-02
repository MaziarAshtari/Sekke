"use client";

/**
 * Sound and browser-notification alerts for timer events.
 * Sounds are synthesized with the Web Audio API (no audio files, CSP-friendly).
 * Browsers only allow audio after a user gesture, so call `unlockAudio()` from click handlers.
 */

let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  if (typeof window === "undefined") return null;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

export function unlockAudio() {
  audio();
}

const CHIMES = {
  // Rising major arpeggio: session finished.
  session: [880, 1108.73, 1318.51, 1760],
  // Falling pair: break is over.
  break: [987.77, 739.99, 587.33],
  // Repeated low warning tones: coin balance reached zero.
  debt: [523.25, 392, 523.25, 392, 261.63],
} as const;

export function playChime(kind: keyof typeof CHIMES) {
  const ac = audio();
  if (!ac) return;
  CHIMES[kind].forEach((freq, i) => {
    const t = ac.currentTime + i * 0.18;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = kind === "debt" ? "triangle" : "sine";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.22, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
    osc.connect(gain).connect(ac.destination);
    osc.start(t);
    osc.stop(t + 1.2);
  });
}

export type NotificationState = NotificationPermission | "unsupported";

export function notificationState(): NotificationState {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  return Notification.permission;
}

export async function requestNotifications(): Promise<NotificationState> {
  const state = notificationState();
  if (state !== "default") return state;
  try {
    return await Notification.requestPermission();
  } catch {
    return notificationState();
  }
}

export function notify(title: string, body: string, tag: string) {
  if (notificationState() !== "granted") return;
  try {
    const n = new Notification(title, { body, tag, icon: "/icon.svg", lang: "fa", dir: "rtl" });
    n.onclick = () => {
      window.focus();
      n.close();
    };
  } catch {
    // Some mobile browsers only allow notifications from a service worker (added with the PWA).
  }
}

/** Fire each alert once per timer, even across tabs and reloads. */
export function alertOnce(key: string): boolean {
  try {
    const k = `sekke-alert:${key}`;
    if (localStorage.getItem(k)) return false;
    localStorage.setItem(k, String(Date.now()));
    return true;
  } catch {
    return true;
  }
}
