import { toEnDigits } from "@/lib/format";
import { addJalaliMonths, jalaliMonthIndex, jalaliMonthOf, type JalaliMonth } from "@/lib/jalali";
import type { DayKey } from "@/lib/time";

/** Money is handled in integer cents (1/100 of the app currency) to avoid float drift. */
export function toCents(amount: number): number {
  return Math.round(amount * 100);
}

export function fromCents(cents: number): number {
  return cents / 100;
}

export function roundMoney(amount: number): number {
  return fromCents(toCents(amount));
}

export type AmountUnit = "RIAL" | "TOMAN";

/** The app currency is Toman; Rial statements are divided by 10. */
export function toAppCurrency(amount: number, unit: AmountUnit): number {
  return unit === "RIAL" ? roundMoney(amount / 10) : roundMoney(amount);
}

/**
 * Parse an amount from user input or a statement cell: Persian/Arabic digits, thousands
 * separators (`,` `٬` `،` spaces), the Persian decimal mark, currency words, a leading or
 * trailing minus and accounting parentheses. Returns null for empty or non-numeric values.
 */
export function parseAmount(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  let text = toEnDigits(value).trim();
  if (!text) return null;
  let negative = false;
  if (/^\(.*\)$/.test(text)) {
    negative = true;
    text = text.slice(1, -1);
  }
  text = text.replace(/[\u2212\u2012\u2013\u2014]/g, "-").replace(/٫/g, ".");
  text = text.replace(/[,٬،\s\u200c\u200f\u200e']/g, "").replace(/[^\d.+-]/g, "");
  if (text.endsWith("-")) {
    negative = !negative;
    text = text.slice(0, -1);
  }
  if (text.startsWith("-")) {
    negative = !negative;
    text = text.slice(1);
  } else if (text.startsWith("+")) {
    text = text.slice(1);
  }
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  const n = Number(text);
  return negative ? -n : n;
}

/** Split an income into its investment share (`ratio`) and spending-account share, to the cent. */
export function splitIncome(amount: number, ratio: number): { investment: number; spending: number } {
  const cents = toCents(amount);
  const investment = Math.round(cents * ratio);
  return { investment: fromCents(investment), spending: fromCents(cents - investment) };
}

export type Deposit = { day: DayKey; amount: number };

export type ReferenceAmount = {
  amount: number;
  /** "complete": average of past complete months; "current": the current month so far; "none": no deposits. */
  basis: "complete" | "current" | "none";
  months: JalaliMonth[];
};

/**
 * Reference amount = average monthly spending-account deposits over the last `months` complete
 * Jalali months before `today`. History starts at the month of the first deposit, so with less
 * history fewer months are averaged (months without deposits inside that range count as zero).
 * With no complete month of history, the current month's deposits so far are used.
 */
export function referenceAmount(deposits: Deposit[], today: DayKey, months: number): ReferenceAmount {
  const relevant = deposits.filter((d) => d.day <= today);
  if (relevant.length === 0) return { amount: 0, basis: "none", months: [] };

  const sums = new Map<number, number>();
  let earliest = Infinity;
  for (const d of relevant) {
    const idx = jalaliMonthIndex(jalaliMonthOf(d.day));
    sums.set(idx, (sums.get(idx) ?? 0) + toCents(d.amount));
    earliest = Math.min(earliest, idx);
  }

  const current = jalaliMonthOf(today);
  const window: JalaliMonth[] = [];
  for (let i = 1; i <= months; i++) {
    const m = addJalaliMonths(current, -i);
    if (jalaliMonthIndex(m) >= earliest) window.push(m);
  }

  if (window.length === 0) {
    return { amount: fromCents(sums.get(jalaliMonthIndex(current)) ?? 0), basis: "current", months: [current] };
  }
  const total = window.reduce((s, m) => s + (sums.get(jalaliMonthIndex(m)) ?? 0), 0);
  return { amount: fromCents(Math.round(total / window.length)), basis: "complete", months: window };
}

/**
 * Coins for a fun purchase: (amount − baseline) / reference × 100 × coinsPerPercent, rounded to
 * cents. Returns null when there is no reference amount to price against.
 */
export function funCoinCost(input: { amount: number; baseline?: number | null; referenceAmount: number; coinsPerPercent: number }): number | null {
  if (!(input.referenceAmount > 0)) return null;
  const excess = Math.max(0, toCents(input.amount) - toCents(input.baseline ?? 0));
  const coins = (excess / toCents(input.referenceAmount)) * 100 * input.coinsPerPercent;
  return Math.round((coins + Number.EPSILON) * 100) / 100;
}

/** Currency value of one coin and of 1% of the reference amount. */
export function coinValue(reference: number, coinsPerPercent: number): { percent: number; coin: number } {
  const percent = reference / 100;
  return { percent, coin: coinsPerPercent > 0 ? percent / coinsPerPercent : 0 };
}
