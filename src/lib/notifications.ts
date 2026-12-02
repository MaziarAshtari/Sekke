import { formatDuration } from "@/lib/format";

/**
 * Timer notification texts, shared by the in-tab alerts (TimerWatcher) and the server's Web Push
 * scheduler. Both use the same tag per event, so a device that gets both shows one notification.
 */
export type TimerNotificationKind = "session" | "break" | "leisure" | "leisure-check";

export type NotificationPayload = { title: string; body: string; tag: string; url: string };

export function timerNotification(kind: TimerNotificationKind, entryId: string, runningMinutes = 0): NotificationPayload {
  switch (kind) {
    case "session":
      return { title: "جلسهٔ تمرکز تمام شد", body: "خلاصهٔ جلسه را بنویسید و استراحت کنید.", tag: `session-${entryId}`, url: "/timer" };
    case "break":
      return {
        title: "استراحت تمام شد",
        body: "وقت جلسهٔ بعدی است؛ از اینجا به بعد اتلاف ثبت می‌شود.",
        tag: `break-${entryId}`,
        url: "/timer",
      };
    case "leisure":
      return { title: "سکه‌هایتان تمام شد", body: "از این لحظه زمان تفریح بدهی سکه می‌شود.", tag: `leisure-${entryId}`, url: "/timer" };
    case "leisure-check":
      return {
        title: "هنوز در تفریح هستید؟",
        body: `تایمر تفریح ${formatDuration(runningMinutes)} است که روشن است و همچنان سکه کم می‌کند.`,
        tag: `leisure-check-${entryId}`,
        url: "/timer",
      };
  }
}

export const TEST_NOTIFICATION: Omit<NotificationPayload, "tag"> = {
  title: "اعلان آزمایشی سکه",
  body: "اعلان‌های پس‌زمینه روی این دستگاه کار می‌کنند.",
  url: "/settings",
};
