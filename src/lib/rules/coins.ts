import type { Settings } from "@/lib/settings/schema";
import { TZDate } from "@date-fns/tz";
import { addDays, dayKeyOf, TZ, type DayKey } from "@/lib/time";
import { MINUTE } from "@/lib/rules/intervals";

/** Round to the 2 decimals stored in the ledger. */
export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export type SessionRules = Pick<
  Settings,
  | "focusMinutes"
  | "fullSessionCoins"
  | "perMinuteCoins"
  | "minSessionMinutes"
  | "noSocialMediaBonus"
  | "multiplierFromSession"
  | "sessionMultiplier"
>;

export type SessionCoins = {
  /** Whole minutes of focused work that count. */
  minutes: number;
  /** Whether the session counts towards the daily session number (>= minimum length). */
  qualifies: boolean;
  /** Coins for the session itself, including the multiplier. */
  base: number;
  multiplied: boolean;
  /** No-social-media bonus (only for qualifying sessions). */
  bonus: number;
  total: number;
};

/**
 * Coins for one focus session.
 * - full session (>= focusMinutes): fullSessionCoins
 * - shorter: perMinuteCoins per minute, only when >= minSessionMinutes, else 0
 * - from the `multiplierFromSession`-th qualifying session of the day: base x sessionMultiplier
 * - no-social-media: +noSocialMediaBonus, only for qualifying sessions (a 1-minute
 *   session must not farm the bonus); the multiplier does not apply to the bonus
 *
 * `sessionNumber` is this session's 1-based position among the day's qualifying sessions.
 */
export function computeSessionCoins(input: {
  durationMs: number;
  sessionNumber: number;
  noSocialMedia: boolean;
  rules: SessionRules;
}): SessionCoins {
  const { rules } = input;
  const minutes = Math.floor(Math.max(0, input.durationMs) / MINUTE);
  const qualifies = minutes >= rules.minSessionMinutes;
  let base = 0;
  if (minutes >= rules.focusMinutes) base = rules.fullSessionCoins;
  else if (qualifies) base = minutes * rules.perMinuteCoins;
  const multiplied = qualifies && input.sessionNumber >= rules.multiplierFromSession;
  if (multiplied) base *= rules.sessionMultiplier;
  base = round2(base);
  const bonus = qualifies && input.noSocialMedia ? round2(rules.noSocialMediaBonus) : 0;
  return { minutes, qualifies, base, multiplied, bonus, total: round2(base + bonus) };
}

/** "HH:mm" -> minutes after midnight. */
export function parseHHmm(value: string): number {
  const [h, m] = value.split(":").map(Number);
  return h * 60 + m;
}

/** The instant at which the Tehran clock shows `hhmm` on `day`. */
export function instantAt(day: DayKey, hhmm: string): number {
  const [y, mo, d] = day.split("-").map(Number);
  const minutes = parseHHmm(hhmm);
  return new TZDate(y, mo - 1, d, Math.floor(minutes / 60), minutes % 60, TZ).getTime();
}

/**
 * Find the occurrence of a daily target time ("HH:mm", Tehran) nearest to `at`.
 * Handles midnight: going to bed at 00:10 against a 23:30 target is 40 minutes late,
 * attributed to the previous day's target.
 */
export function nearestTarget(at: number, hhmm: string): { day: DayKey; diffMinutes: number } {
  const today = dayKeyOf(at);
  let best: { day: DayKey; diffMinutes: number } | null = null;
  for (const day of [addDays(today, -1), today, addDays(today, 1)]) {
    const diffMinutes = Math.abs(at - instantAt(day, hhmm)) / MINUTE;
    if (!best || diffMinutes < best.diffMinutes) best = { day, diffMinutes };
  }
  return best!;
}

export type SleepRules = Pick<
  Settings,
  "targetBedTime" | "targetWakeTime" | "sleepWindowMinutes" | "wakeBonus" | "bedBonus" | "minSleepMinutesForBonus"
>;

export type SleepBonus = { kind: "bed" | "wake"; day: DayKey; coins: number; diffMinutes: number };

/**
 * Bed and wake bonuses for one completed sleep. Each bonus is keyed by the target's day so
 * it can be granted at most once per night. Naps shorter than `minSleepMinutesForBonus` earn nothing.
 */
export function computeSleepBonuses(input: { sleptAt: number; wokeAt: number; rules: SleepRules }): SleepBonus[] {
  const { rules } = input;
  if ((input.wokeAt - input.sleptAt) / MINUTE < rules.minSleepMinutesForBonus) return [];
  const out: SleepBonus[] = [];
  const bed = nearestTarget(input.sleptAt, rules.targetBedTime);
  if (bed.diffMinutes <= rules.sleepWindowMinutes && rules.bedBonus > 0) {
    out.push({ kind: "bed", day: bed.day, coins: rules.bedBonus, diffMinutes: bed.diffMinutes });
  }
  const wake = nearestTarget(input.wokeAt, rules.targetWakeTime);
  if (wake.diffMinutes <= rules.sleepWindowMinutes && rules.wakeBonus > 0) {
    out.push({ kind: "wake", day: wake.day, coins: rules.wakeBonus, diffMinutes: wake.diffMinutes });
  }
  return out;
}

/**
 * Full-day logging: the waking period (wake-up -> going to sleep) qualifies when its
 * unlogged minutes are within the limit and it is long enough to be a real day.
 */
export function qualifiesForFullDay(input: {
  wakingMinutes: number;
  unloggedMinutes: number;
  rules: Pick<Settings, "fullDayMaxUnloggedMinutes" | "fullDayMinWakingMinutes">;
}): boolean {
  return (
    input.wakingMinutes >= input.rules.fullDayMinWakingMinutes &&
    input.unloggedMinutes <= input.rules.fullDayMaxUnloggedMinutes
  );
}
