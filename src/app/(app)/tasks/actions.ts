"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { requireSession } from "@/server/auth/session";
import { formatDuration, toEnDigits } from "@/lib/format";
import { estimateMinutesFromHours, MAX_ESTIMATE_MINUTES, MIN_ESTIMATE_MINUTES } from "@/lib/rules/tasks";
import { cancelTask, completeTask, createTask, TaskError, updateTask } from "@/server/tasks";
import type { ActionResult } from "@/app/(app)/timer-actions";

function errorMessage(err: TaskError): string {
  switch (err.code) {
    case "not_found":
      return "کار پیدا نشد.";
    case "not_open":
      return "این کار دیگر باز نیست.";
    case "estimate_locked":
      return "تخمین پس از ساخت کار قفل است و تغییر نمی‌کند. این تلاش در تاریخچه ثبت شد.";
    case "session_running":
      return "اول جلسهٔ تمرکز در جریانِ این کار را تمام کنید.";
    case "shortfall":
      return "کار واقعی کمتر از حد لازم برای پاداش است.";
  }
}

async function run<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  await requireSession();
  try {
    const data = await fn();
    refresh();
    return { ok: true, data };
  } catch (err) {
    if (err instanceof TaskError) return { ok: false, error: errorMessage(err) };
    console.error("[actions] Task action failed", err);
    return { ok: false, error: "خطای غیرمنتظره رخ داد." };
  }
}

const uuid = z.uuid();
const title = z.string().trim().min(1, "عنوان الزامی است.").max(120, "عنوان باید حداکثر ۱۲۰ نویسه باشد.");
const description = z.string().trim().max(2000, "توضیحات باید حداکثر ۲۰۰۰ نویسه باشد.").optional();
const hours = z
  .string()
  .transform((s) => Number(toEnDigits(s.trim()).replace("٫", ".").replace("/", ".")))
  .pipe(
    z.number().refine(
      (h) => estimateMinutesFromHours(h) !== null,
      `تخمین باید بین ${formatDuration(MIN_ESTIMATE_MINUTES)} و ${formatDuration(MAX_ESTIMATE_MINUTES)} باشد.`,
    ),
  );

const createSchema = z.object({ title, description, estimateHours: hours });

export async function createTaskAction(input: { title: string; description?: string; estimateHours: string }): Promise<ActionResult<{ id: string }>> {
  const parsed = createSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "ورودی نامعتبر است." };
  return run(async () => {
    const task = await createTask({
      title: parsed.data.title,
      description: parsed.data.description,
      estimateMinutes: estimateMinutesFromHours(parsed.data.estimateHours)!,
    });
    return { id: task.id };
  });
}

const updateSchema = z.object({ id: uuid, title, description, estimateHours: hours.optional() });

/** Edits title/description. An estimate that differs from the locked one is audited and refused. */
export async function updateTaskAction(input: {
  id: string;
  title: string;
  description?: string;
  estimateHours?: string;
}): Promise<ActionResult> {
  const parsed = updateSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "ورودی نامعتبر است." };
  const { id, estimateHours, ...rest } = parsed.data;
  return run(async () => {
    await updateTask(id, {
      ...rest,
      estimateMinutes: estimateHours === undefined ? undefined : estimateMinutesFromHours(estimateHours)!,
    });
    return undefined;
  });
}

export type CompleteResult =
  | { status: "rewarded"; coins: number }
  | { status: "completed" }
  | { status: "shortfall"; workMinutes: number; requiredMinutes: number; shortfallMinutes: number };

/**
 * Complete a task. Without `withoutReward`, a task short of the required work time is not
 * completed; the shortfall is returned so the user can keep working or confirm.
 */
export async function completeTaskAction(id: string, withoutReward: boolean): Promise<ActionResult<CompleteResult>> {
  const parsed = uuid.safeParse(id);
  if (!parsed.success) return { ok: false, error: "شناسه نامعتبر است." };
  await requireSession();
  try {
    const res = await completeTask(parsed.data, { withoutReward });
    refresh();
    return { ok: true, data: res.rewarded ? { status: "rewarded", coins: res.coins } : { status: "completed" } };
  } catch (err) {
    if (err instanceof TaskError && err.code === "shortfall" && err.detail) {
      const d = err.detail;
      return {
        ok: true,
        data: { status: "shortfall", workMinutes: d.workMinutes, requiredMinutes: d.requiredMinutes, shortfallMinutes: d.shortfallMinutes },
      };
    }
    if (err instanceof TaskError) return { ok: false, error: errorMessage(err) };
    console.error("[actions] Task completion failed", err);
    return { ok: false, error: "خطای غیرمنتظره رخ داد." };
  }
}

export async function cancelTaskAction(id: string): Promise<ActionResult> {
  const parsed = uuid.safeParse(id);
  if (!parsed.success) return { ok: false, error: "شناسه نامعتبر است." };
  return run(async () => {
    await cancelTask(parsed.data);
    return undefined;
  });
}
