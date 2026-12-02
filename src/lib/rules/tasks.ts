import { round2 } from "@/lib/rules/coins";
import { MINUTE } from "@/lib/rules/intervals";

export const MIN_ESTIMATE_MINUTES = 15;
export const MAX_ESTIMATE_MINUTES = 200 * 60;

/** Estimated hours (e.g. 1.5) to whole minutes, or null when out of range. */
export function estimateMinutesFromHours(hours: number): number | null {
  if (!Number.isFinite(hours)) return null;
  const minutes = Math.round(hours * 60);
  if (minutes < MIN_ESTIMATE_MINUTES || minutes > MAX_ESTIMATE_MINUTES) return null;
  return minutes;
}

/** Completion reward: `coinsPerHour` per estimated hour. */
export function taskReward(estimateMinutes: number, coinsPerHour: number): number {
  return round2((estimateMinutes / 60) * coinsPerHour);
}

export type WorkPiece = { start: number; end: number | null; plannedEnd: number | null };

/**
 * Linked WORK time in minutes. A running session counts up to `now`, capped at its
 * planned end like a finished session is.
 */
export function linkedWorkMinutes(pieces: WorkPiece[], now: number): number {
  let ms = 0;
  for (const p of pieces) {
    const end = p.end ?? Math.min(now, p.plannedEnd ?? now);
    ms += Math.max(0, end - p.start);
  }
  return ms / MINUTE;
}

export type CompletionCheck = {
  eligible: boolean;
  /** Work needed for the reward (minutes). */
  requiredMinutes: number;
  shortfallMinutes: number;
  /** Work / estimate, not capped at 1. */
  progress: number;
};

export function checkCompletion(input: { estimateMinutes: number; workMinutes: number; minWorkRatio: number }): CompletionCheck {
  const requiredMinutes = input.estimateMinutes * input.minWorkRatio;
  // Compare in milliseconds so float noise in minutes cannot flip the result.
  const eligible = Math.round(input.workMinutes * MINUTE) >= Math.round(requiredMinutes * MINUTE);
  return {
    eligible,
    requiredMinutes,
    shortfallMinutes: eligible ? 0 : requiredMinutes - input.workMinutes,
    progress: input.estimateMinutes > 0 ? input.workMinutes / input.estimateMinutes : 0,
  };
}
