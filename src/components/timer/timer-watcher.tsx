"use client";

import { useEffect, useMemo } from "react";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";
import { MINUTE } from "@/lib/rules/intervals";
import { alertOnce, notify, playChime } from "@/lib/client/alerts";
import type { ActiveTimerDTO } from "@/server/day";
import { formatClock, useServerNow } from "./use-clock";

// Alerts for events older than this (e.g. after reopening the app hours later) are skipped.
const STALE_MS = 5 * MINUTE;

/**
 * Mounted once in the app layout: plays a sound and shows a notification when a focus
 * session or a break ends, and mirrors the countdown in the tab title.
 */
export function TimerWatcher({
  active,
  serverNow,
  breakMaxMinutes,
}: {
  active: ActiveTimerDTO | null;
  serverNow: number;
  breakMaxMinutes: number;
}) {
  const now = useServerNow(serverNow);
  const pathname = usePathname();
  const router = useRouter();

  const activeId = active?.id ?? null;
  const event = useMemo(() => {
    if (!active) return null;
    if (active.category === "WORK" && active.plannedEnd) return { kind: "session" as const, at: active.plannedEnd };
    if (active.category === "BREAK") return { kind: "break" as const, at: active.startedAt + breakMaxMinutes * MINUTE };
    return null;
  }, [active, breakMaxMinutes]);

  useEffect(() => {
    if (!activeId || !event || now < event.at || now - event.at > STALE_MS) return;
    if (!alertOnce(`${activeId}:${event.kind}`)) return;
    playChime(event.kind);
    if (event.kind === "session") {
      notify("جلسهٔ تمرکز تمام شد", "خلاصهٔ جلسه را بنویسید و استراحت کنید.", `session-${activeId}`);
      if (pathname !== "/timer") {
        toast.success("جلسهٔ تمرکز تمام شد", {
          duration: Infinity,
          action: { label: "ثبت خلاصه", onClick: () => router.push("/timer") },
        });
      }
    } else {
      notify("استراحت تمام شد", "وقت جلسهٔ بعدی است؛ از اینجا به بعد اتلاف ثبت می‌شود.", `break-${activeId}`);
      toast.warning("استراحت تمام شد", { description: "از اینجا به بعد اتلاف ثبت می‌شود." });
    }
  }, [activeId, event, now, pathname, router]);

  useEffect(() => {
    const base = "سکه";
    if (!event) {
      document.title = base;
      return;
    }
    const left = event.at - now;
    const label = event.kind === "session" ? "تمرکز" : "استراحت";
    document.title = left > 0 ? `${formatClock(left)} · ${label}` : `${label} تمام شد · ${base}`;
    return () => {
      document.title = base;
    };
  }, [event, now]);

  return null;
}
