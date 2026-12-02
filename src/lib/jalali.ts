import { getDate, getMonth, getYear, newDate } from "date-fns-jalali";
import { toEnDigits } from "@/lib/format";
import { isDayKey, type DayKey } from "@/lib/time";

/** A Jalali calendar month; `month` is 1–12. */
export type JalaliMonth = { year: number; month: number };

// Calendar conversions use local noon so the host time zone (UTC in tests, Tehran in
// production) can never shift the date.
function localNoon(day: DayKey): Date {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d, 12);
}

function localDayKey(date: Date): DayKey {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function jalaliParts(day: DayKey): { year: number; month: number; day: number } {
  const d = localNoon(day);
  return { year: getYear(d), month: getMonth(d) + 1, day: getDate(d) };
}

/** Gregorian day key of a Jalali date, or null if the date does not exist. */
export function jalaliToDayKey(year: number, month: number, day: number): DayKey | null {
  if (![year, month, day].every(Number.isInteger) || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = newDate(year, month - 1, day, 12);
  if (Number.isNaN(date.getTime())) return null;
  const key = localDayKey(date);
  const back = jalaliParts(key);
  // newDate() rolls over invalid days (e.g. 31 Mehr); reject them.
  return back.year === year && back.month === month && back.day === day ? key : null;
}

export function jalaliMonthOf(day: DayKey): JalaliMonth {
  const { year, month } = jalaliParts(day);
  return { year, month };
}

export function addJalaliMonths(m: JalaliMonth, n: number): JalaliMonth {
  const index = m.year * 12 + (m.month - 1) + n;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

export function jalaliMonthIndex(m: JalaliMonth): number {
  return m.year * 12 + (m.month - 1);
}

export function jalaliMonthKey(m: JalaliMonth): string {
  return `${m.year}-${String(m.month).padStart(2, "0")}`;
}

/** "1405/09/11" (ASCII digits) for form inputs. */
export function formatJalaliInput(day: DayKey): string {
  const p = jalaliParts(day);
  return `${p.year}/${String(p.month).padStart(2, "0")}/${String(p.day).padStart(2, "0")}`;
}

const DATE_RE = /(\d{1,4})\s*[/\-.]\s*(\d{1,2})\s*[/\-.]\s*(\d{1,4})/;

function fromParts(y: number, m: number, d: number): DayKey | null {
  // Jalali years are ~1300–1500; Gregorian ~1900–2100.
  if (y >= 1200 && y < 1700) return jalaliToDayKey(y, m, d);
  if (y >= 1900 && y < 2200) {
    const key = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    if (!isDayKey(key)) return null;
    const date = new Date(`${key}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(key) ? key : null;
  }
  return null;
}

/**
 * Parse a date typed by the user or found in a bank statement into a Gregorian day key.
 * Accepts Jalali or Gregorian dates as y/m/d or d/m/y with `/`, `-` or `.` separators,
 * compact yyyymmdd, Persian/Arabic digits, an optional trailing time, and spreadsheet date cells.
 */
export function parseStatementDate(value: unknown): DayKey | null {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    // Spreadsheet date cells come back as UTC midnight of the calendar date.
    return value.toISOString().slice(0, 10);
  }
  if (typeof value === "number") return Number.isInteger(value) ? parseStatementDate(String(value)) : null;
  if (typeof value !== "string") return null;
  const text = toEnDigits(value).trim();
  const compact = /^(\d{4})(\d{2})(\d{2})$/.exec(text);
  if (compact) return fromParts(Number(compact[1]), Number(compact[2]), Number(compact[3]));
  const m = DATE_RE.exec(text);
  if (!m) return null;
  const [a, b, c] = [m[1], m[2], m[3]];
  if (a.length === 4) return fromParts(Number(a), Number(b), Number(c));
  if (c.length === 4) return fromParts(Number(c), Number(b), Number(a));
  return null;
}

/** Jalali-only parsing for the app's own date inputs (y/m/d). */
export function parseJalaliInput(value: string): DayKey | null {
  const m = DATE_RE.exec(toEnDigits(value).trim());
  if (!m || m[1].length !== 4) return null;
  const y = Number(m[1]);
  if (y < 1300 || y >= 1600) return null;
  return jalaliToDayKey(y, Number(m[2]), Number(m[3]));
}

const TIME_RE = /(\d{1,2}):(\d{2})(?::(\d{2}))?/;

/** Normalize a time cell (text, a spreadsheet time or a fraction of a day) to "HH:mm[:ss]". */
export function parseStatementTime(value: unknown): string | null {
  const pad = (n: number) => String(n).padStart(2, "0");
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return `${pad(value.getUTCHours())}:${pad(value.getUTCMinutes())}:${pad(value.getUTCSeconds())}`;
  }
  if (typeof value === "number") {
    if (value < 0 || value >= 1) return null;
    const secs = Math.round(value * 86_400);
    return `${pad(Math.floor(secs / 3600))}:${pad(Math.floor(secs / 60) % 60)}:${pad(secs % 60)}`;
  }
  if (typeof value !== "string") return null;
  const m = TIME_RE.exec(toEnDigits(value));
  if (!m) return null;
  const [h, min, s] = [Number(m[1]), Number(m[2]), m[3] === undefined ? null : Number(m[3])];
  if (h > 23 || min > 59 || (s !== null && s > 59)) return null;
  return s === null ? `${pad(h)}:${pad(min)}` : `${pad(h)}:${pad(min)}:${pad(s)}`;
}
