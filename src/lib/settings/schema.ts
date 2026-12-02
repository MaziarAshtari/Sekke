import { z } from "zod";

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Expected HH:mm");
const nonNeg = z.number().min(0);
const posInt = z.number().int().positive();

/**
 * Every tunable rule of the app. Stored as JSON in `settings_version`.
 * Missing keys in older stored versions fall back to these defaults.
 */
export const settingsSchema = z.object({
  // Focus sessions
  focusMinutes: posInt.default(50),
  fullSessionCoins: nonNeg.default(10),
  perMinuteCoins: nonNeg.default(0.2),
  minSessionMinutes: posInt.default(25),
  noSocialMediaBonus: nonNeg.default(2),
  multiplierFromSession: posInt.default(5),
  sessionMultiplier: z.number().min(1).default(1.25),

  // Breaks
  breakFreeMinutes: posInt.default(10),
  breakMaxMinutes: posInt.default(15),

  // Tasks
  coinsPerTaskHour: nonNeg.default(5),
  taskMinWorkRatio: z.number().min(0).max(1).default(0.5),

  // Sleep
  targetWakeTime: hhmm.default("07:00"),
  targetBedTime: hhmm.default("23:30"),
  sleepWindowMinutes: posInt.default(30),
  wakeBonus: nonNeg.default(5),
  bedBonus: nonNeg.default(5),
  // Sleep shorter than this (e.g. a nap) earns no bed/wake bonus.
  minSleepMinutesForBonus: posInt.default(180),

  // Full-day logging
  fullDayBonus: nonNeg.default(3),
  fullDayMaxUnloggedMinutes: posInt.default(30),
  // A waking period shorter than this is not treated as a "day" for the bonus.
  fullDayMinWakingMinutes: posInt.default(360),

  // Manual entries and locking
  manualWindowMinutes: posInt.default(120),
  manualMaxMinutesPerDay: posInt.default(60),
  dayLockHours: posInt.default(24),

  // Spending
  leisureMinutesPerCoin: z.number().positive().default(2),
  // A leisure timer running this long asks "still on leisure?" (it keeps charging).
  leisureConfirmAfterMinutes: posInt.default(180),
  coinsPerPercent: z.number().positive().default(20),
  referenceMonths: posInt.default(3),

  // Money
  currencyLabel: z.string().min(1).max(20).default("تومان"),
  investmentRatio: z.number().min(0).max(1).default(0.5),
});

export type Settings = z.infer<typeof settingsSchema>;

export const DEFAULT_SETTINGS: Settings = settingsSchema.parse({});

/** Parse stored JSON leniently: unknown keys are dropped, missing keys get defaults. */
export function parseStoredSettings(values: unknown): Settings {
  const parsed = settingsSchema.safeParse(values ?? {});
  return parsed.success ? parsed.data : DEFAULT_SETTINGS;
}

export type SettingsVersionLike = { effectiveFrom: string; createdAt: Date; values: unknown };

/**
 * Pick the version in effect on `day`: the newest (by createdAt) among versions
 * whose effectiveFrom <= day. Falls back to defaults.
 */
export function selectSettingsVersion<T extends SettingsVersionLike>(versions: T[], day: string): T | undefined {
  let best: T | undefined;
  for (const v of versions) {
    if (v.effectiveFrom > day) continue;
    if (
      !best ||
      v.effectiveFrom > best.effectiveFrom ||
      (v.effectiveFrom === best.effectiveFrom && v.createdAt.getTime() > best.createdAt.getTime())
    ) {
      best = v;
    }
  }
  return best;
}
