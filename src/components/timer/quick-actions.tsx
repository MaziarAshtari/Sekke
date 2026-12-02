"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Hourglass, Moon, Play, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatCoins, formatNumber } from "@/lib/format";
import { requestNotifications, unlockAudio } from "@/lib/client/alerts";
import { sleepAction, startFocusAction, wakeAction } from "@/app/(app)/timer-actions";
import type { ActiveTimerDTO } from "@/server/day";
import { LeisureButton } from "@/components/leisure/leisure";
import { ManualEntryDialog } from "./manual-entry-dialog";

export function QuickActions({
  active,
  manualWindowMinutes,
  manualRemainingMinutes,
  balance,
  leisureMinutesPerCoin,
}: {
  active: ActiveTimerDTO | null;
  manualWindowMinutes: number;
  manualRemainingMinutes: number;
  balance: number;
  leisureMinutesPerCoin: number;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [manualOpen, setManualOpen] = useState(false);
  const sleeping = active?.category === "SLEEP";
  const inSession = active?.category === "WORK";

  function focus() {
    if (inSession) {
      router.push("/timer");
      return;
    }
    unlockAudio();
    void requestNotifications();
    startTransition(async () => {
      const res = await startFocusAction(null);
      if (!res.ok) toast.error(res.error);
      else router.push("/timer");
    });
  }

  function sleep() {
    startTransition(async () => {
      const res = await sleepAction();
      if (!res.ok) return void toast.error(res.error);
      const fd = res.data.fullDay;
      toast.success("شب بخیر 🌙", {
        description: fd ? `+${formatCoins(fd.coins)} سکه برای ثبت کامل روز` : undefined,
      });
    });
  }

  function wake() {
    startTransition(async () => {
      const res = await wakeAction();
      if (!res.ok) return void toast.error(res.error);
      const total = res.data.bonuses.reduce((s, b) => s + b.coins, 0);
      toast.success("صبح بخیر ☀️", {
        description:
          total > 0
            ? `+${formatCoins(total)} سکه برای ${res.data.bonuses.map((b) => (b.kind === "bed" ? "خواب" : "بیداری")).join(" و ")} به‌موقع`
            : `${formatNumber(Math.round(res.data.sleptMinutes / 6) / 10, 1)} ساعت خوابیدید.`,
      });
    });
  }

  return (
    <div className="grid grid-cols-2 gap-3">
      <Button className="h-20 flex-col gap-1.5 text-sm font-bold" onClick={focus} disabled={pending || sleeping}>
        <Play className="size-6" />
        {inSession ? "ادامهٔ جلسه" : "شروع تمرکز"}
      </Button>
      <Button variant="secondary" className="h-20 flex-col gap-1.5 text-sm" onClick={() => setManualOpen(true)} disabled={pending}>
        <Hourglass className="size-6 text-cat-waste" />
        ثبت اتلاف
      </Button>
      <Button
        variant="secondary"
        className="h-20 flex-col gap-1.5 text-sm"
        onClick={sleep}
        disabled={pending || sleeping || inSession}
      >
        <Moon className="size-6 text-cat-sleep" />
        خوابیدم
      </Button>
      <Button
        variant={sleeping ? "default" : "secondary"}
        className="h-20 flex-col gap-1.5 text-sm"
        onClick={wake}
        disabled={pending || !sleeping}
      >
        <Sun className="size-6 text-coin" />
        بیدار شدم
      </Button>
      <LeisureButton className="col-span-2" active={active} balance={balance} minutesPerCoin={leisureMinutesPerCoin} />

      <ManualEntryDialog
        open={manualOpen}
        onOpenChange={setManualOpen}
        windowMinutes={manualWindowMinutes}
        remainingMinutes={manualRemainingMinutes}
      />
    </div>
  );
}
