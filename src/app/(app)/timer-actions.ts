"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { requireSession } from "@/server/auth/session";
import { formatNumber, toEnDigits } from "@/lib/format";
import { formatJalaliDay } from "@/lib/time";
import { resolveClockRange } from "@/lib/rules/manual";
import {
  addManualEntry,
  confirmLeisure,
  deleteManualEntry,
  finishFocus,
  goToSleep,
  MANUAL_CATEGORIES,
  startFocus,
  startLeisure,
  stopTimer,
  TimerError,
  wakeUp,
  type FinishResult,
  type LeisureStart,
  type SleepResult,
  type WakeResult,
} from "@/server/timer";

export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

function errorMessage(err: TimerError): string {
  switch (err.code) {
    case "already_running":
      return "یک جلسهٔ تمرکز در جریان است.";
    case "no_active_timer":
      return "تایمر فعالی وجود ندارد.";
    case "session_needs_summary":
      return "اول جلسهٔ تمرکز فعلی را با نوشتن خلاصه تمام کنید.";
    case "not_in_session":
      return "جلسهٔ تمرکز فعالی وجود ندارد.";
    case "sleeping":
      return "در حالت خواب هستید؛ اول «بیدار شدم» را بزنید.";
    case "not_sleeping":
      return "در حالت خواب نیستید.";
    case "task_unavailable":
      return "این کار در دسترس نیست.";
    case "day_locked":
      return "این روز قفل شده و قابل تغییر نیست.";
    case "not_manual":
      return "فقط ثبت‌های دستی قابل حذف هستند.";
    case "not_found":
      return "ثبت پیدا نشد.";
    case "leisure_running":
      return "تایمر تفریح در جریان است.";
    case "manual_invalid": {
      const d = err.detail;
      if (!d) return "بازهٔ زمانی نامعتبر است.";
      switch (d.code) {
        case "invalid_range":
          return "زمان پایان باید بعد از زمان شروع باشد.";
        case "in_future":
          return "نمی‌توان زمان آینده را ثبت کرد.";
        case "too_old":
          return `ثبت دستی فقط برای ${formatNumber(d.windowMinutes)} دقیقهٔ اخیر ممکن است.`;
        case "daily_limit":
          return `سقف ثبت دستی روز ${formatJalaliDay(d.day, "d MMMM")} پر است (باقی‌مانده: ${formatNumber(d.remainingMinutes)} دقیقه).`;
        case "overlap":
          return "این بازه با ثبت دیگری هم‌پوشانی دارد.";
      }
    }
  }
}

async function run<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  await requireSession();
  try {
    const data = await fn();
    refresh();
    return { ok: true, data };
  } catch (err) {
    if (err instanceof TimerError) return { ok: false, error: errorMessage(err) };
    console.error("[actions] Timer action failed", err);
    return { ok: false, error: "خطای غیرمنتظره رخ داد." };
  }
}

const uuid = z.uuid();

export async function startFocusAction(taskId: string | null): Promise<ActionResult> {
  const parsed = taskId ? uuid.safeParse(taskId) : null;
  if (parsed && !parsed.success) return { ok: false, error: "کار نامعتبر است." };
  return run(async () => {
    await startFocus({ taskId: parsed?.data ?? null });
    return undefined;
  });
}

const finishSchema = z.object({
  summary: z
    .string()
    .trim()
    .min(1, "خلاصهٔ جلسه الزامی است.")
    .max(200, "خلاصه باید حداکثر ۲۰۰ نویسه باشد.")
    .refine((s) => !/[\r\n]/.test(s), "خلاصه باید یک خط باشد."),
  noSocialMedia: z.boolean(),
});

export async function finishFocusAction(input: { summary: string; noSocialMedia: boolean }): Promise<ActionResult<FinishResult>> {
  const parsed = finishSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "ورودی نامعتبر است." };
  return run(() => finishFocus(parsed.data));
}

export async function stopTimerAction(): Promise<ActionResult> {
  return run(async () => {
    await stopTimer();
    return undefined;
  });
}

export async function sleepAction(): Promise<ActionResult<SleepResult>> {
  return run(() => goToSleep());
}

export async function wakeAction(): Promise<ActionResult<WakeResult>> {
  return run(() => wakeUp());
}

export async function startLeisureAction(): Promise<ActionResult<LeisureStart>> {
  return run(() => startLeisure());
}

export async function confirmLeisureAction(): Promise<ActionResult<{ confirmedAt: number }>> {
  return run(() => confirmLeisure());
}

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "ساعت نامعتبر است.");
const manualSchema = z.object({
  category: z.enum(MANUAL_CATEGORIES),
  start: hhmm,
  end: hhmm,
});

export async function addManualEntryAction(input: { category: string; start: string; end: string }): Promise<ActionResult> {
  const parsed = manualSchema.safeParse({ ...input, start: toEnDigits(input.start), end: toEnDigits(input.end) });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "ورودی نامعتبر است." };
  return run(async () => {
    const range = resolveClockRange(parsed.data.start, parsed.data.end, Date.now());
    await addManualEntry({ category: parsed.data.category, ...range });
    return undefined;
  });
}

export async function deleteManualEntryAction(id: string): Promise<ActionResult> {
  const parsed = uuid.safeParse(id);
  if (!parsed.success) return { ok: false, error: "شناسه نامعتبر است." };
  return run(async () => {
    await deleteManualEntry(parsed.data);
    return undefined;
  });
}


