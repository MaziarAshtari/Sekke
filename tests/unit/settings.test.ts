import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, parseStoredSettings, selectSettingsVersion, settingsSchema } from "@/lib/settings/schema";

describe("settings defaults", () => {
  it("matches the documented rules", () => {
    expect(DEFAULT_SETTINGS).toMatchObject({
      focusMinutes: 50,
      fullSessionCoins: 10,
      perMinuteCoins: 0.2,
      minSessionMinutes: 25,
      noSocialMediaBonus: 2,
      multiplierFromSession: 5,
      sessionMultiplier: 1.25,
      breakFreeMinutes: 10,
      breakMaxMinutes: 15,
      coinsPerTaskHour: 5,
      taskMinWorkRatio: 0.5,
      sleepWindowMinutes: 30,
      wakeBonus: 5,
      bedBonus: 5,
      fullDayBonus: 3,
      fullDayMaxUnloggedMinutes: 30,
      manualWindowMinutes: 120,
      manualMaxMinutesPerDay: 60,
      dayLockHours: 24,
      leisureMinutesPerCoin: 2,
      leisureConfirmAfterMinutes: 180,
      coinsPerPercent: 20,
      referenceMonths: 3,
      investmentRatio: 0.5,
      currencyLabel: "تومان",
    });
  });

  it("fills missing keys of older stored versions with defaults", () => {
    const s = parseStoredSettings({ focusMinutes: 45, legacyKey: true });
    expect(s.focusMinutes).toBe(45);
    expect(s.fullSessionCoins).toBe(10);
    expect("legacyKey" in s).toBe(false);
  });

  it("rejects invalid values", () => {
    expect(settingsSchema.safeParse({ targetWakeTime: "25:00" }).success).toBe(false);
    expect(settingsSchema.safeParse({ investmentRatio: 1.5 }).success).toBe(false);
  });
});

describe("selectSettingsVersion", () => {
  const v = (effectiveFrom: string, createdAt: string, tag: string) => ({
    effectiveFrom,
    createdAt: new Date(createdAt),
    values: { tag },
  });
  const versions = [
    v("2000-01-01", "2026-01-01T00:00:00Z", "seed"),
    v("2026-12-02", "2026-12-01T10:00:00Z", "first-change"),
    v("2026-12-02", "2026-12-01T18:00:00Z", "second-change-same-day"),
    v("2026-12-03", "2026-12-02T09:00:00Z", "scheduled"),
  ];

  it("uses the seed version before any change", () => {
    expect(selectSettingsVersion(versions, "2026-12-01")?.values).toEqual({ tag: "seed" });
  });

  it("uses the newest change for a day when several were scheduled", () => {
    expect(selectSettingsVersion(versions, "2026-12-02")?.values).toEqual({ tag: "second-change-same-day" });
  });

  it("does not apply versions scheduled for a future day", () => {
    expect(selectSettingsVersion(versions, "2026-12-02")?.values).not.toEqual({ tag: "scheduled" });
    expect(selectSettingsVersion(versions, "2026-12-03")?.values).toEqual({ tag: "scheduled" });
  });

  it("returns undefined when nothing applies", () => {
    expect(selectSettingsVersion([], "2026-12-02")).toBeUndefined();
  });
});
