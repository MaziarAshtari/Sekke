"use client";

import { useEffect, useState, useTransition } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { toast } from "sonner";
import { Bell, BellOff, Coffee, Loader2, Play, Square, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { formatNumber } from "@/lib/format";
import { MINUTE } from "@/lib/rules/intervals";
import type { SessionRules } from "@/lib/rules/coins";
import { notificationState, requestNotifications, unlockAudio, type NotificationState } from "@/lib/client/alerts";
import type { ActiveTimerDTO } from "@/server/day";
import { startFocusAction, stopTimerAction, wakeAction } from "@/app/(app)/timer-actions";
import { TimerRing, CATEGORY_COLORS } from "./timer-ring";
import { formatClock, useServerNow } from "./use-clock";
import { FinishSessionDialog } from "./finish-dialog";
import { CoinAmount, LeisureButton, liveBalanceOf } from "@/components/leisure/leisure";
import { leisureZeroAt } from "@/lib/rules/leisure";

export type TimerSettings = SessionRules & { breakFreeMinutes: number; breakMaxMinutes: number };

const NO_TASK = "none";

export function TimerPanel({
  active,
  serverNow,
  settings,
  sessionNumber,
  tasks,
  balance,
  leisureMinutesPerCoin,
}: {
  active: ActiveTimerDTO | null;
  serverNow: number;
  settings: TimerSettings;
  /** Number this session will have among today's qualifying sessions. */
  sessionNumber: number;
  tasks: { id: string; title: string }[];
  /** Settled ledger balance. */
  balance: number;
  leisureMinutesPerCoin: number;
}) {
  const now = useServerNow(serverNow);
  const [pending, startTransition] = useTransition();
  const [taskId, setTaskId] = useState(NO_TASK);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [autoOpenedFor, setAutoOpenedFor] = useState<string | null>(null);

  const isWork = active?.category === "WORK";
  const remaining = isWork && active.plannedEnd ? active.plannedEnd - now : 0;
  const completed = isWork && remaining <= 0;

  // Open the summary dialog once when the countdown reaches zero.
  if (completed && autoOpenedFor !== active.id) {
    setAutoOpenedFor(active.id);
    setDialogOpen(true);
  }

  function act(fn: () => Promise<{ ok: boolean; error?: string }>, success?: string) {
    unlockAudio();
    startTransition(async () => {
      const res = await fn();
      if (!res.ok) toast.error(res.error);
      else if (success) toast.success(success);
    });
  }

  function start() {
    void requestNotifications();
    act(() => startFocusAction(taskId === NO_TASK ? null : taskId));
  }

  let view: React.ReactNode;
  if (!active) {
    view = (
      <Ring progress={1} color={CATEGORY_COLORS.WORK} label="آمادهٔ تمرکز" time={formatClock(settings.focusMinutes * MINUTE)} />
    );
  } else if (active.category === "WORK") {
    const planned = (active.plannedEnd ?? now) - active.startedAt;
    view = (
      <Ring
        progress={planned > 0 ? Math.max(0, remaining) / planned : 0}
        color={CATEGORY_COLORS.WORK}
        label={completed ? "زمان جلسه تمام شد" : "تمرکز"}
        time={formatClock(remaining)}
        sub={active.taskTitle ?? undefined}
      />
    );
  } else if (active.category === "BREAK") {
    const elapsed = now - active.startedAt;
    const free = settings.breakFreeMinutes * MINUTE;
    const max = settings.breakMaxMinutes * MINUTE;
    const over = elapsed > max;
    const color = over ? CATEGORY_COLORS.WASTE : elapsed > free ? CATEGORY_COLORS.GRACE : CATEGORY_COLORS.BREAK;
    view = (
      <Ring
        progress={over ? 1 : Math.max(0, max - elapsed) / max}
        color={color}
        label={over ? "اتلاف وقت" : elapsed > free ? "مهلت اضافهٔ استراحت" : "استراحت"}
        time={over ? `+${formatClock(elapsed - max)}` : formatClock(max - elapsed)}
        sub={over ? "بیش از سقف استراحت؛ به‌عنوان اتلاف ثبت می‌شود" : `تا ${formatNumber(settings.breakMaxMinutes)} دقیقه استراحت است`}
      />
    );
  } else if (active.category === "SLEEP") {
    view = <Ring progress={1} color={CATEGORY_COLORS.SLEEP} label="در خواب" time={formatClock(now - active.startedAt)} />;
  } else if (active.category === "LEISURE" && active.leisure) {
    const live = liveBalanceOf(active, balance, now);
    const base = active.leisure.baseBalance;
    const zeroAt = leisureZeroAt({ ...active.leisure, startedAt: active.startedAt });
    const debt = live < 0 || zeroAt === null;
    view = (
      <Ring
        progress={debt || base <= 0 ? 1 : live / base}
        color={debt ? "var(--destructive)" : CATEGORY_COLORS.LEISURE}
        label={debt ? "تفریح با بدهی سکه" : "تفریح · زمان باقی‌مانده"}
        time={debt ? `+${formatClock(now - (zeroAt ?? active.startedAt))}` : formatClock((zeroAt ?? now) - now)}
        sub={<CoinAmount value={live} className="text-base" />}
      />
    );
  } else {
    view = (
      <Ring
        progress={1}
        color={CATEGORY_COLORS[active.category]}
        label="تایمر فعال"
        time={formatClock(now - active.startedAt)}
      />
    );
  }

  return (
    <div className="flex flex-col items-center gap-8">
      <AnimatePresence mode="wait">
        <motion.div
          key={active ? `${active.category}-${active.id}` : "idle"}
          initial={{ opacity: 0, scale: 0.94 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.96 }}
          transition={{ duration: 0.3 }}
          className="w-full max-w-[22rem]"
        >
          {view}
        </motion.div>
      </AnimatePresence>

      <div className="flex w-full max-w-sm flex-col gap-3">
        {!active ? (
          <>
            <div className="space-y-2">
              <Label>کار مرتبط (اختیاری)</Label>
              <Select value={taskId} onValueChange={setTaskId} dir="rtl">
                <SelectTrigger className="h-11 w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_TASK}>بدون کار مشخص</SelectItem>
                  {tasks.map((t) => (
                    <SelectItem key={t.id} value={t.id}>
                      {t.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {tasks.length === 0 ? <p className="text-xs text-muted-foreground">کاری ثبت نشده است.</p> : null}
            </div>
            <Button size="lg" className="h-14 text-lg font-bold" onClick={start} disabled={pending}>
              {pending ? <Loader2 className="size-5 animate-spin" /> : <Play className="size-5" />}
              شروع جلسهٔ {formatNumber(settings.focusMinutes)} دقیقه‌ای
            </Button>
            <LeisureButton active={active} balance={balance} minutesPerCoin={leisureMinutesPerCoin} />
          </>
        ) : null}

        {active?.category === "WORK" ? (
          <Button
            size="lg"
            variant={completed ? "default" : "secondary"}
            className="h-14 text-lg font-bold"
            onClick={() => {
              unlockAudio();
              setDialogOpen(true);
            }}
          >
            <Square className="size-5" />
            {completed ? "ثبت خلاصه و پایان جلسه" : "پایان زودتر جلسه"}
          </Button>
        ) : null}

        {active?.category === "BREAK" ? (
          <div className="grid grid-cols-2 gap-3">
            <Button size="lg" className="h-14 font-bold" onClick={start} disabled={pending}>
              <Play className="size-5" />
              جلسهٔ بعد
            </Button>
            <Button size="lg" variant="secondary" className="h-14" onClick={() => act(stopTimerAction, "استراحت تمام شد.")} disabled={pending}>
              <Coffee className="size-5" />
              پایان استراحت
            </Button>
            <LeisureButton className="col-span-2" active={active} balance={balance} minutesPerCoin={leisureMinutesPerCoin} />
          </div>
        ) : null}

        {active?.category === "LEISURE" ? (
          <LeisureButton active={active} balance={balance} minutesPerCoin={leisureMinutesPerCoin} />
        ) : null}

        {active?.category === "SLEEP" ? (
          <Button
            size="lg"
            className="h-14 text-lg font-bold"
            onClick={() => act(wakeAction, "صبح بخیر!")}
            disabled={pending}
          >
            <Sun className="size-5" />
            بیدار شدم
          </Button>
        ) : null}

        {active && active.category === "WASTE" ? (
          <Button size="lg" variant="secondary" className="h-14" onClick={() => act(stopTimerAction)} disabled={pending}>
            <Square className="size-5" />
            توقف
          </Button>
        ) : null}

        <NotificationHint />
      </div>

      {isWork ? (
        <FinishSessionDialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          elapsedMs={Math.min(now, active.plannedEnd ?? now) - active.startedAt}
          completed={completed}
          sessionNumber={sessionNumber}
          rules={settings}
        />
      ) : null}
    </div>
  );
}

function Ring({ progress, color, label, time, sub }: { progress: number; color: string; label: string; time: string; sub?: React.ReactNode }) {
  return (
    <TimerRing progress={progress} color={color} className="w-full">
      <span className="text-sm font-medium text-muted-foreground">{label}</span>
      <span className="tabular my-1 text-6xl font-black tracking-tight md:text-7xl" dir="ltr">
        {time}
      </span>
      {sub ? <span className="max-w-[70%] truncate text-xs text-muted-foreground">{sub}</span> : null}
    </TimerRing>
  );
}

function NotificationHint() {
  const [state, setState] = useState<NotificationState>("unsupported");
  useEffect(() => {
    // Permission is only readable in the browser.
    const id = window.setTimeout(() => setState(notificationState()), 0);
    return () => window.clearTimeout(id);
  }, []);
  if (state === "granted" || state === "unsupported") return null;
  return (
    <button
      type="button"
      onClick={async () => setState(await requestNotifications())}
      className="mx-auto flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
      disabled={state === "denied"}
    >
      {state === "denied" ? <BellOff className="size-3.5" /> : <Bell className="size-3.5" />}
      {state === "denied" ? "اعلان‌های مرورگر مسدود است" : "فعال‌سازی اعلان پایان جلسه و استراحت"}
    </button>
  );
}

