"use server";

import { refresh } from "next/cache";
import { settingsSchema } from "@/lib/settings/schema";
import { SETTINGS_GROUPS } from "@/lib/settings/fields";
import { toEnDigits } from "@/lib/format";
import { requireSession } from "@/server/auth/session";
import { scheduleSettings } from "@/server/settings";
import { getDb } from "@/lib/db";

export type SettingsFormState = {
  status: "idle" | "saved" | "error";
  message?: string;
  fieldErrors?: Record<string, string>;
  effectiveFrom?: string;
};

const FIELDS = SETTINGS_GROUPS.flatMap((g) => g.fields);

export async function saveSettingsAction(_prev: SettingsFormState, formData: FormData): Promise<SettingsFormState> {
  await requireSession();
  const raw: Record<string, unknown> = {};
  for (const f of FIELDS) {
    const value = String(formData.get(f.key) ?? "").trim();
    if (f.kind === "int" || f.kind === "number") raw[f.key] = value === "" ? NaN : Number(toEnDigits(value));
    else if (f.kind === "time") raw[f.key] = toEnDigits(value);
    // Free text (currency label) is kept as typed.
    else raw[f.key] = value;
  }

  const parsed = settingsSchema.safeParse(raw);
  const fieldErrors: Record<string, string> = {};
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0]);
      fieldErrors[key] ??= "مقدار نامعتبر است.";
    }
  } else {
    const s = parsed.data;
    if (s.breakMaxMinutes < s.breakFreeMinutes) fieldErrors.breakMaxMinutes = "سقف استراحت نباید کمتر از استراحت عادی باشد.";
    if (s.minSessionMinutes > s.focusMinutes) fieldErrors.minSessionMinutes = "نباید از طول جلسه بیشتر باشد.";
  }
  if (Object.keys(fieldErrors).length > 0 || !parsed.success) {
    return { status: "error", message: "لطفاً خطاهای فرم را برطرف کنید.", fieldErrors };
  }

  const { effectiveFrom } = await getDb().$transaction((tx) => scheduleSettings(parsed.data, tx));
  refresh();
  return { status: "saved", effectiveFrom };
}
