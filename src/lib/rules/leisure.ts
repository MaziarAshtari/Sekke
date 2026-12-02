import { round2 } from "@/lib/rules/coins";
import { MINUTE } from "@/lib/rules/intervals";
import { addDays, dayKeyOf, startOfDay, type DayKey } from "@/lib/time";

/** Exact (unrounded) coin cost of `elapsedMs` of leisure. */
export function leisureCost(elapsedMs: number, minutesPerCoin: number): number {
  return Math.max(0, elapsedMs) / MINUTE / minutesPerCoin;
}

/** Whole leisure minutes a balance buys (0 when in debt). */
export function leisureMinutesFor(balance: number, minutesPerCoin: number): number {
  return Math.floor(Math.max(0, balance) * minutesPerCoin);
}

/**
 * Balance while a leisure timer runs. `baseBalance` is the balance without any of this
 * timer's charges, so the value is the same whether or not the server has settled yet.
 */
export function liveLeisureBalance(input: { baseBalance: number; startedAt: number; now: number; minutesPerCoin: number }): number {
  return input.baseBalance - leisureCost(input.now - input.startedAt, input.minutesPerCoin);
}

/** When the balance reaches zero, or null if it was already zero or negative at the start. */
export function leisureZeroAt(input: { baseBalance: number; startedAt: number; minutesPerCoin: number }): number | null {
  if (input.baseBalance <= 0) return null;
  return input.startedAt + input.baseBalance * input.minutesPerCoin * MINUTE;
}

export type LeisureCharge = { day: DayKey; delta: number; cumulative: number };

/**
 * Ledger charges still due for a leisure timer.
 * - While running, only whole elapsed minutes are charged; the final settlement charges the exact time.
 * - Cumulative targets are rounded to cents, so rounding never accumulates across charges.
 * - A charge never spans a Tehran midnight: time is attributed to the day it was spent.
 * `delta` is the positive number of coins to deduct.
 */
export function planLeisureCharges(input: {
  startedAt: number;
  until: number;
  /** Coins already charged for this timer (positive). */
  charged: number;
  minutesPerCoin: number;
  final: boolean;
}): LeisureCharge[] {
  const { startedAt, minutesPerCoin } = input;
  const elapsed = Math.max(0, input.until - startedAt);
  const end = startedAt + (input.final ? elapsed : Math.floor(elapsed / MINUTE) * MINUTE);
  const target = (at: number) => round2(leisureCost(at - startedAt, minutesPerCoin));

  const out: LeisureCharge[] = [];
  let charged = round2(input.charged);
  // Time already paid for; charging resumes from here.
  let cursor = Math.min(end, startedAt + charged * minutesPerCoin * MINUTE);
  while (cursor < end) {
    const day = dayKeyOf(cursor);
    const nextMidnight = startOfDay(addDays(day, 1)).getTime();
    const stop = Math.min(end, nextMidnight);
    const cumulative = target(stop);
    const delta = round2(cumulative - charged);
    if (delta > 0) {
      out.push({ day, delta, cumulative });
      charged = cumulative;
    }
    cursor = stop;
  }
  return out;
}

/**
 * When to ask "still on leisure?": `afterMinutes` after the start, or after the last
 * confirmation. The timer is never stopped automatically.
 */
export function leisureCheckAt(input: { startedAt: number; lastConfirmedAt: number | null; afterMinutes: number }): number {
  return (input.lastConfirmedAt ?? input.startedAt) + input.afterMinutes * MINUTE;
}
