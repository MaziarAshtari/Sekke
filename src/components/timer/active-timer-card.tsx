"use client";

import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { MINUTE } from "@/lib/rules/intervals";
import type { ActiveTimerDTO } from "@/server/day";
import { CATEGORY_LABELS } from "@/lib/labels";
import { leisureZeroAt } from "@/lib/rules/leisure";
import { CATEGORY_COLORS, TimerRing } from "./timer-ring";
import { formatClock, useServerNow } from "./use-clock";

/** Compact live view of the running timer for the dashboard. */
export function ActiveTimerCard({
  active,
  serverNow,
  breakMaxMinutes,
}: {
  active: ActiveTimerDTO | null;
  serverNow: number;
  breakMaxMinutes: number;
}) {
  const now = useServerNow(serverNow);

  if (!active) {
    return (
      <Link href="/timer" className="group flex items-center gap-4">
        <TimerRing progress={0} color={CATEGORY_COLORS.WORK} className="size-20" stroke={22} />
        <div className="flex-1">
          <p className="font-bold">تایمری فعال نیست</p>
          <p className="text-sm text-muted-foreground">یک جلسهٔ تمرکز شروع کنید.</p>
        </div>
        <ChevronLeft className="size-5 text-muted-foreground transition-transform group-hover:-translate-x-1" />
      </Link>
    );
  }

  let progress = 1;
  let time = formatClock(now - active.startedAt);
  let color: string = CATEGORY_COLORS[active.category];
  let label: string = CATEGORY_LABELS[active.category];
  if (active.category === "WORK" && active.plannedEnd) {
    const planned = active.plannedEnd - active.startedAt;
    const left = active.plannedEnd - now;
    progress = Math.max(0, left) / planned;
    time = formatClock(left);
    label = left > 0 ? "جلسهٔ تمرکز" : "جلسه تمام شد؛ خلاصه را بنویسید";
  } else if (active.category === "BREAK") {
    const max = breakMaxMinutes * MINUTE;
    const elapsed = now - active.startedAt;
    if (elapsed > max) {
      color = CATEGORY_COLORS.WASTE;
      label = "اتلاف (استراحت طولانی)";
      time = `+${formatClock(elapsed - max)}`;
    } else {
      progress = (max - elapsed) / max;
      time = formatClock(max - elapsed);
    }
  } else if (active.category === "LEISURE" && active.leisure) {
    const zeroAt = leisureZeroAt({ ...active.leisure, startedAt: active.startedAt });
    if (zeroAt !== null && now < zeroAt) {
      progress = (zeroAt - now) / (zeroAt - active.startedAt);
      time = formatClock(zeroAt - now);
      label = "تفریح · زمان باقی‌مانده";
    } else {
      color = "var(--destructive)";
      label = "تفریح با بدهی سکه";
      time = `+${formatClock(now - (zeroAt ?? active.startedAt))}`;
    }
  }

  return (
    <Link href="/timer" className="group flex items-center gap-4">
      <TimerRing progress={progress} color={color} className="size-20" stroke={22} />
      <div className="min-w-0 flex-1">
        <p className="text-sm text-muted-foreground">{label}</p>
        <p className="tabular text-3xl font-black" dir="ltr" style={{ textAlign: "right" }}>
          {time}
        </p>
        {active.taskTitle ? <p className="truncate text-xs text-muted-foreground">{active.taskTitle}</p> : null}
      </div>
      <ChevronLeft className="size-5 text-muted-foreground transition-transform group-hover:-translate-x-1" />
    </Link>
  );
}
