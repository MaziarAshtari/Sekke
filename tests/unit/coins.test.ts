import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "@/lib/settings/schema";
import {
  computeSessionCoins,
  computeSleepBonuses,
  instantAt,
  nearestTarget,
  qualifiesForFullDay,
} from "@/lib/rules/coins";
import { MINUTE } from "@/lib/rules/intervals";

const rules = DEFAULT_SETTINGS;
const coins = (minutes: number, sessionNumber = 1, noSocialMedia = false, r = rules) =>
  computeSessionCoins({ durationMs: minutes * MINUTE, sessionNumber, noSocialMedia, rules: r });

describe("session coins", () => {
  it("pays 10 coins for a full 50-minute session", () => {
    expect(coins(50)).toMatchObject({ minutes: 50, qualifies: true, base: 10, bonus: 0, total: 10 });
  });

  it("pays 0.2 coins per minute for shorter sessions of at least 25 minutes", () => {
    expect(coins(25).base).toBe(5);
    expect(coins(37).base).toBe(7.4);
    expect(coins(49).base).toBe(9.8);
  });

  it("pays nothing below 25 minutes", () => {
    expect(coins(24)).toMatchObject({ qualifies: false, base: 0, total: 0 });
    expect(coins(0).total).toBe(0);
  });

  it("counts only whole minutes", () => {
    expect(computeSessionCoins({ durationMs: 25 * MINUTE - 1, sessionNumber: 1, noSocialMedia: false, rules }).base).toBe(0);
  });

  it("adds the no-social-media bonus to qualifying sessions only", () => {
    expect(coins(50, 1, true)).toMatchObject({ base: 10, bonus: 2, total: 12 });
    expect(coins(30, 1, true)).toMatchObject({ base: 6, bonus: 2, total: 8 });
    expect(coins(10, 1, true)).toMatchObject({ base: 0, bonus: 0, total: 0 });
  });

  it("multiplies session coins by 1.25 from the 5th session of the day", () => {
    expect(coins(50, 4).base).toBe(10);
    expect(coins(50, 5)).toMatchObject({ base: 12.5, multiplied: true });
    expect(coins(50, 9).base).toBe(12.5);
    expect(coins(30, 5).base).toBe(7.5);
  });

  it("does not multiply the no-social-media bonus", () => {
    expect(coins(50, 5, true)).toMatchObject({ base: 12.5, bonus: 2, total: 14.5 });
  });

  it("never multiplies a non-qualifying session", () => {
    expect(coins(20, 6)).toMatchObject({ base: 0, multiplied: false });
  });

  it("follows configured values", () => {
    const custom = { ...rules, focusMinutes: 45, fullSessionCoins: 12, perMinuteCoins: 0.25, minSessionMinutes: 20 };
    expect(coins(45, 1, false, custom).base).toBe(12);
    expect(coins(20, 1, false, custom).base).toBe(5);
    expect(coins(19, 1, false, custom).base).toBe(0);
  });
});

describe("sleep targets", () => {
  it("finds the nearest target across midnight", () => {
    // 00:10 Tehran on 2026-12-03 vs a 23:30 target: 40 minutes after the 2026-12-02 target.
    const at = instantAt("2026-12-03", "00:10");
    expect(nearestTarget(at, "23:30")).toEqual({ day: "2026-12-02", diffMinutes: 40 });
    expect(nearestTarget(instantAt("2026-12-02", "23:05"), "23:30")).toEqual({ day: "2026-12-02", diffMinutes: 25 });
  });

  it("grants bed and wake bonuses within ±30 minutes", () => {
    const sleptAt = instantAt("2026-12-02", "23:50");
    const wokeAt = instantAt("2026-12-03", "06:35");
    expect(computeSleepBonuses({ sleptAt, wokeAt, rules })).toEqual([
      { kind: "bed", day: "2026-12-02", coins: 5, diffMinutes: 20 },
      { kind: "wake", day: "2026-12-03", coins: 5, diffMinutes: 25 },
    ]);
  });

  it("includes the window boundary and excludes anything beyond it", () => {
    const onEdge = computeSleepBonuses({
      sleptAt: instantAt("2026-12-03", "00:00"),
      wokeAt: instantAt("2026-12-03", "07:31"),
      rules,
    });
    expect(onEdge.map((b) => b.kind)).toEqual(["bed"]);
  });

  it("grants nothing for naps shorter than the minimum sleep", () => {
    expect(
      computeSleepBonuses({ sleptAt: instantAt("2026-12-03", "05:00"), wokeAt: instantAt("2026-12-03", "07:00"), rules }),
    ).toEqual([]);
  });
});

describe("full-day logging bonus", () => {
  it("requires at most 30 unlogged waking minutes", () => {
    expect(qualifiesForFullDay({ wakingMinutes: 16 * 60, unloggedMinutes: 30, rules })).toBe(true);
    expect(qualifiesForFullDay({ wakingMinutes: 16 * 60, unloggedMinutes: 31, rules })).toBe(false);
  });

  it("ignores waking periods too short to be a day", () => {
    expect(qualifiesForFullDay({ wakingMinutes: 120, unloggedMinutes: 0, rules })).toBe(false);
  });
});
