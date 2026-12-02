import { describe, expect, it } from "vitest";
import {
  checkCompletion,
  estimateMinutesFromHours,
  linkedWorkMinutes,
  taskReward,
} from "@/lib/rules/tasks";
import { leisureCost, leisureMinutesFor, leisureZeroAt, liveLeisureBalance, planLeisureCharges } from "@/lib/rules/leisure";
import { instantAt } from "@/lib/rules/coins";

const MIN = 60_000;

describe("task rules", () => {
  it("converts estimated hours to minutes within range", () => {
    expect(estimateMinutesFromHours(1.5)).toBe(90);
    expect(estimateMinutesFromHours(0.25)).toBe(15);
    expect(estimateMinutesFromHours(0.1)).toBeNull();
    expect(estimateMinutesFromHours(201)).toBeNull();
    expect(estimateMinutesFromHours(Number.NaN)).toBeNull();
  });

  it("pays 5 coins per estimated hour (configurable)", () => {
    expect(taskReward(120, 5)).toBe(10);
    expect(taskReward(90, 5)).toBe(7.5);
    expect(taskReward(20, 5)).toBe(1.67);
    expect(taskReward(60, 8)).toBe(8);
  });

  it("is eligible only at >= 50% of the estimate", () => {
    expect(checkCompletion({ estimateMinutes: 120, workMinutes: 60, minWorkRatio: 0.5 })).toMatchObject({
      eligible: true,
      requiredMinutes: 60,
      shortfallMinutes: 0,
      progress: 0.5,
    });
    expect(checkCompletion({ estimateMinutes: 120, workMinutes: 59.9, minWorkRatio: 0.5 })).toMatchObject({ eligible: false });
    const short = checkCompletion({ estimateMinutes: 120, workMinutes: 40, minWorkRatio: 0.5 });
    expect(short.shortfallMinutes).toBe(20);
    expect(checkCompletion({ estimateMinutes: 60, workMinutes: 90, minWorkRatio: 0.5 }).progress).toBe(1.5);
  });

  it("sums linked work, capping a running session at its planned end", () => {
    const t0 = 1_000_000_000_000;
    const pieces = [
      { start: t0, end: t0 + 50 * MIN, plannedEnd: t0 + 50 * MIN },
      // Running and already past its planned end: counts 50, not 70.
      { start: t0 + 100 * MIN, end: null, plannedEnd: t0 + 150 * MIN },
    ];
    expect(linkedWorkMinutes(pieces, t0 + 170 * MIN)).toBe(100);
    expect(linkedWorkMinutes(pieces, t0 + 110 * MIN)).toBe(60);
  });
});

describe("leisure rules", () => {
  it("costs 1 coin per 2 minutes (configurable)", () => {
    expect(leisureCost(10 * MIN, 2)).toBe(5);
    expect(leisureCost(10 * MIN, 5)).toBe(2);
    expect(leisureMinutesFor(12.5, 2)).toBe(25);
    expect(leisureMinutesFor(-3, 2)).toBe(0);
  });

  it("drains the live balance into debt and reports when it hits zero", () => {
    const start = 1_000_000_000_000;
    expect(leisureZeroAt({ baseBalance: 5, startedAt: start, minutesPerCoin: 2 })).toBe(start + 10 * MIN);
    expect(leisureZeroAt({ baseBalance: 0, startedAt: start, minutesPerCoin: 2 })).toBeNull();
    expect(liveLeisureBalance({ baseBalance: 5, startedAt: start, now: start + 14 * MIN, minutesPerCoin: 2 })).toBe(-2);
  });

  it("charges whole minutes while running and exact time at the end", () => {
    const start = instantAt("2026-06-10", "15:00");
    expect(planLeisureCharges({ startedAt: start, until: start + 3.5 * MIN, charged: 0, minutesPerCoin: 2, final: false })).toEqual([
      { day: "2026-06-10", delta: 1.5, cumulative: 1.5 },
    ]);
    // Already charged for 3 minutes; nothing new until the 4th minute completes.
    expect(planLeisureCharges({ startedAt: start, until: start + 3.9 * MIN, charged: 1.5, minutesPerCoin: 2, final: false })).toEqual([]);
    expect(planLeisureCharges({ startedAt: start, until: start + 3.5 * MIN, charged: 1.5, minutesPerCoin: 2, final: true })).toEqual([
      { day: "2026-06-10", delta: 0.25, cumulative: 1.75 },
    ]);
  });

  it("does not accumulate rounding errors with an awkward rate", () => {
    const start = instantAt("2026-06-10", "15:00");
    let charged = 0;
    for (let m = 1; m <= 9; m++) {
      for (const c of planLeisureCharges({ startedAt: start, until: start + m * MIN, charged, minutesPerCoin: 3, final: false })) {
        charged = c.cumulative;
      }
    }
    expect(charged).toBe(3);
  });

  it("splits a charge at Tehran midnight", () => {
    const start = instantAt("2026-06-10", "23:50");
    const charges = planLeisureCharges({ startedAt: start, until: start + 30 * MIN, charged: 0, minutesPerCoin: 2, final: true });
    expect(charges).toEqual([
      { day: "2026-06-10", delta: 5, cumulative: 5 },
      { day: "2026-06-11", delta: 10, cumulative: 15 },
    ]);
  });
});
