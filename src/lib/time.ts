import { TZDate } from "@date-fns/tz";
import { format as formatGregorian } from "date-fns";
import { format as formatJalaliRaw, startOfWeek as jalaliStartOfWeek } from "date-fns-jalali";
import { faIR } from "date-fns-jalali/locale";
import { toFaDigits } from "@/lib/format";

/** All day boundaries in the app are Asia/Tehran calendar days. */
export const TZ = "Asia/Tehran";

/** A Tehran calendar date in Gregorian ISO form, e.g. "2026-12-02". */
export type DayKey = string;

const DAY_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isDayKey(value: string): value is DayKey {
  return DAY_KEY_RE.test(value);
}

export function inTehran(date: Date | number = Date.now()): TZDate {
  return new TZDate(typeof date === "number" ? date : date.getTime(), TZ);
}

export function dayKeyOf(date: Date | number = Date.now()): DayKey {
  return formatGregorian(inTehran(date), "yyyy-MM-dd");
}

function parseDayKey(day: DayKey): [number, number, number] {
  if (!isDayKey(day)) throw new Error(`Invalid day key: ${day}`);
  const [y, m, d] = day.split("-").map(Number);
  return [y, m, d];
}

/** Instant at which the given Tehran day starts. */
export function startOfDay(day: DayKey): Date {
  const [y, m, d] = parseDayKey(day);
  return new Date(new TZDate(y, m - 1, d, TZ).getTime());
}

/** Instant at which the given Tehran day ends (exclusive, i.e. start of next day). */
export function endOfDay(day: DayKey): Date {
  return startOfDay(addDays(day, 1));
}

export function addDays(day: DayKey, n: number): DayKey {
  const [y, m, d] = parseDayKey(day);
  // Calendar arithmetic in UTC is independent of the Tehran offset.
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Prisma maps DATE columns to JS Dates at UTC midnight. */
export function dayKeyToDbDate(day: DayKey): Date {
  parseDayKey(day);
  return new Date(`${day}T00:00:00.000Z`);
}

export function dbDateToDayKey(date: Date): DayKey {
  return date.toISOString().slice(0, 10);
}

/** A day becomes read-only `lockHours` after it ends. */
export function dayLockedAt(day: DayKey, lockHours: number): Date {
  return new Date(endOfDay(day).getTime() + lockHours * 3_600_000);
}

export function isDayLocked(day: DayKey, lockHours: number, now: Date = new Date()): boolean {
  return now.getTime() >= dayLockedAt(day, lockHours).getTime();
}

/** First day (Saturday) of the Jalali week containing `day`. */
export function weekStart(day: DayKey): DayKey {
  return dayKeyOf(jalaliStartOfWeek(inTehran(startOfDay(day)), { locale: faIR }));
}

/** Format an instant as a Jalali date/time in Tehran time (Persian digits). */
export function formatJalali(date: Date | number, pattern = "d MMMM yyyy"): string {
  return toFaDigits(formatJalaliRaw(inTehran(date), pattern, { locale: faIR }));
}

export function formatJalaliDay(day: DayKey, pattern = "EEEE d MMMM yyyy"): string {
  return formatJalali(startOfDay(day), pattern);
}
