"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Gamepad2, Loader2, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { AnimatedNumber } from "@/components/animated-number";
import { useServerNow } from "@/components/timer/use-clock";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatCoins, formatDuration } from "@/lib/format";
import { leisureMinutesFor, liveLeisureBalance } from "@/lib/rules/leisure";
import { requestNotifications, unlockAudio } from "@/lib/client/alerts";
import { startLeisureAction, stopTimerAction } from "@/app/(app)/timer-actions";
import type { ActiveTimerDTO } from "@/server/day";
import { cn } from "@/lib/utils";

/** Balance right now: drains live while a leisure timer runs. */
export function liveBalanceOf(active: ActiveTimerDTO | null, balance: number, now: number): number {
  if (!active?.leisure) return balance;
  return liveLeisureBalance({ ...active.leisure, startedAt: active.startedAt, now });
}

/** Coin amount, red with a "debt" label when negative. */
export function CoinAmount({ value, className }: { value: number; className?: string }) {
  const debt = value < 0;
  return (
    <span className={cn("tabular", debt ? "font-bold text-destructive" : undefined, className)}>
      {debt ? `${formatCoins(Math.abs(value))} سکه بدهی` : `${formatCoins(value)} سکه`}
    </span>
  );
}

/**
 * "Start leisure" quick action. Shows how many minutes the balance buys; starting with no
 * coins asks for confirmation because the timer immediately creates coin debt.
 */
export function LeisureButton({
  active,
  balance,
  minutesPerCoin,
  className,
}: {
  active: ActiveTimerDTO | null;
  balance: number;
  minutesPerCoin: number;
  className?: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const running = active?.category === "LEISURE";
  const blocked = active?.category === "WORK" || active?.category === "SLEEP";
  const minutes = leisureMinutesFor(balance, minutesPerCoin);

  function start() {
    unlockAudio();
    void requestNotifications();
    setConfirmOpen(false);
    startTransition(async () => {
      const res = await startLeisureAction();
      if (!res.ok) return void toast.error(res.error);
      toast.success("تفریح شروع شد", {
        description: res.data.balance > 0 ? `${formatDuration(leisureMinutesFor(res.data.balance, res.data.minutesPerCoin))} تفریح دارید.` : "سکه‌ای ندارید؛ زمان تفریح بدهی می‌شود.",
      });
      router.push("/timer");
    });
  }

  function stop() {
    startTransition(async () => {
      const res = await stopTimerAction();
      if (!res.ok) toast.error(res.error);
      else toast.success("تفریح تمام شد.");
    });
  }

  if (running) {
    return (
      <Button variant="secondary" className={cn("h-14 gap-2 text-sm font-bold", className)} onClick={stop} disabled={pending}>
        {pending ? <Loader2 className="size-5 animate-spin" /> : <Square className="size-5 text-cat-leisure" />}
        پایان تفریح
      </Button>
    );
  }

  return (
    <>
      <Button
        variant="outline"
        className={cn("h-14 justify-between gap-2 text-sm", className)}
        onClick={() => (balance > 0 ? start() : setConfirmOpen(true))}
        disabled={pending || blocked}
        title={blocked ? "اول جلسهٔ تمرکز یا خواب را تمام کنید." : undefined}
      >
        <span className="flex items-center gap-2 font-bold">
          {pending ? <Loader2 className="size-5 animate-spin" /> : <Gamepad2 className="size-5 text-cat-leisure" />}
          شروع تفریح
        </span>
        <span className={cn("text-xs", balance > 0 ? "text-muted-foreground" : "font-bold text-destructive")}>
          {balance > 0 ? (minutes >= 1 ? `${formatDuration(minutes)} موجود` : "کمتر از ۱ دقیقه") : "بدون سکه"}
        </span>
      </Button>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>سکه‌ای برای تفریح ندارید</DialogTitle>
            <DialogDescription>
              موجودی شما <CoinAmount value={balance} /> است. اگر ادامه دهید، هر {formatDuration(minutesPerCoin)} تفریح یک سکه
              بدهی اضافه می‌کند.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="destructive" onClick={start} disabled={pending}>
              شروع با بدهی
            </Button>
            <Button variant="secondary" onClick={() => setConfirmOpen(false)}>
              منصرف شدم
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Big dashboard balance; drains live during leisure and turns red as coin debt. */
export function LiveBalance({ active, balance, serverNow }: { active: ActiveTimerDTO | null; balance: number; serverNow: number }) {
  const now = useServerNow(serverNow);
  const value = liveBalanceOf(active, balance, now);
  const debt = value < 0;
  return (
    <>
      <p className={cn("tabular text-6xl font-black tracking-tight md:text-7xl", debt ? "text-destructive" : "text-coin")}>
        {active?.leisure ? formatCoins(value) : <AnimatedNumber value={value} />}
      </p>
      {debt ? <Badge variant="destructive">بدهی سکه: {formatCoins(-value)}</Badge> : null}
      {active?.leisure ? <p className="text-xs text-cat-leisure">در حال تفریح · موجودی لحظه‌به‌لحظه کم می‌شود</p> : null}
    </>
  );
}
