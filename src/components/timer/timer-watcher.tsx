"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { MINUTE } from "@/lib/rules/intervals";
import { leisureZeroAt, liveLeisureBalance } from "@/lib/rules/leisure";
import { alertOnce, notify, playChime } from "@/lib/client/alerts";
import { formatCoins } from "@/lib/format";
import { stopTimerAction } from "@/app/(app)/timer-actions";
import type { ActiveTimerDTO } from "@/server/day";
import { formatClock, useServerNow } from "./use-clock";

// Alerts for events older than this (e.g. after reopening the app hours later) are skipped.
const STALE_MS = 5 * MINUTE;

/**
 * Mounted once in the app layout: plays a sound and shows a notification when a focus
 * session or a break ends or the leisure balance runs out, and mirrors the countdown in the tab title.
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
  const [debtAlertFor, setDebtAlertFor] = useState<string | null>(null);

  const activeId = active?.id ?? null;
  const event = useMemo(() => {
    if (!active) return null;
    if (active.category === "WORK" && active.plannedEnd) return { kind: "session" as const, at: active.plannedEnd };
    if (active.category === "BREAK") return { kind: "break" as const, at: active.startedAt + breakMaxMinutes * MINUTE };
    if (active.category === "LEISURE" && active.leisure) {
      const at = leisureZeroAt({ ...active.leisure, startedAt: active.startedAt });
      // Starting with no coins was already confirmed, so there is no zero crossing to announce.
      return at === null ? null : { kind: "leisure" as const, at };
    }
    return null;
  }, [active, breakMaxMinutes]);

  useEffect(() => {
    if (!activeId || !event || now < event.at) return;
    const stale = now - event.at > STALE_MS;
    // The debt dialog is shown even when the user returns late; sounds only for fresh events.
    if (stale && event.kind !== "leisure") return;
    if (!alertOnce(`${activeId}:${event.kind}`)) return;
    if (event.kind === "leisure") {
      // Deferred: the dialog opens from the clock tick, not synchronously inside the effect.
      window.setTimeout(() => setDebtAlertFor(activeId), 0);
      if (stale) return;
      playChime("debt");
      notify("سکه‌هایتان تمام شد", "از این لحظه زمان تفریح بدهی سکه می‌شود.", `leisure-${activeId}`);
      return;
    }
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
      document.title = active?.category === "LEISURE" ? `بدهی سکه · تفریح` : base;
      return;
    }
    const left = event.at - now;
    if (event.kind === "leisure") {
      document.title = left > 0 ? `${formatClock(left)} · تفریح` : `بدهی سکه · تفریح`;
    } else {
      const label = event.kind === "session" ? "تمرکز" : "استراحت";
      document.title = left > 0 ? `${formatClock(left)} · ${label}` : `${label} تمام شد · ${base}`;
    }
    return () => {
      document.title = base;
    };
  }, [event, now, active?.category]);

  const open = debtAlertFor !== null && debtAlertFor === activeId && active?.category === "LEISURE";
  const balance = active?.leisure ? liveLeisureBalance({ ...active.leisure, startedAt: active.startedAt, now }) : 0;
  return <DebtDialog open={open} balance={balance} onClose={() => setDebtAlertFor(null)} />;
}

function DebtDialog({ open, balance, onClose }: { open: boolean; balance: number; onClose: () => void }) {
  const [pending, startTransition] = useTransition();
  function stop() {
    startTransition(async () => {
      const res = await stopTimerAction();
      if (!res.ok) toast.error(res.error);
      else toast.success("تفریح تمام شد.");
      onClose();
    });
  }
  return (
    <Dialog open={open} onOpenChange={(o) => (o ? null : onClose())}>
      <DialogContent className="border-destructive/60 sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-destructive">
            <AlertTriangle className="size-5" />
            سکه‌هایتان تمام شد
          </DialogTitle>
          <DialogDescription>
            موجودی به صفر رسید. اگر تفریح را ادامه دهید، موجودی منفی می‌شود و بدهی سکه می‌سازید.
            {balance < 0 ? (
              <span className="mt-2 block font-bold text-destructive">بدهی فعلی: {formatCoins(-balance)} سکه</span>
            ) : null}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2">
          <Button onClick={stop} disabled={pending}>
            <Square className="size-4" />
            پایان تفریح
          </Button>
          <Button variant="outline" className="text-destructive" onClick={onClose} disabled={pending}>
            ادامه با بدهی
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
