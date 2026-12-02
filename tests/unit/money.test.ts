import { describe, expect, it } from "vitest";
import { jalaliToDayKey } from "@/lib/jalali";
import { coinValue, funCoinCost, parseAmount, referenceAmount, splitIncome, toAppCurrency } from "@/lib/rules/money";

const J = (y: number, m: number, d: number) => {
  const key = jalaliToDayKey(y, m, d);
  if (!key) throw new Error(`invalid Jalali date ${y}/${m}/${d}`);
  return key;
};

// 11 Azar 1405 = 2026-12-02. Complete months before it: Aban, Mehr, Shahrivar.
const TODAY = J(1405, 9, 11);

describe("splitIncome", () => {
  it("splits 50/50 by default ratio", () => {
    expect(splitIncome(10_000_000, 0.5)).toEqual({ investment: 5_000_000, spending: 5_000_000 });
  });

  it("keeps the two shares summing exactly to the amount (odd cents)", () => {
    const s = splitIncome(1001.01, 0.5);
    expect(s).toEqual({ investment: 500.51, spending: 500.5 });
    expect(Math.round((s.investment + s.spending) * 100)).toBe(100101);
  });

  it("supports a configurable ratio, including 0 and 1", () => {
    expect(splitIncome(1_000_000, 0.3)).toEqual({ investment: 300_000, spending: 700_000 });
    expect(splitIncome(1_000_000, 0)).toEqual({ investment: 0, spending: 1_000_000 });
    expect(splitIncome(1_000_000, 1)).toEqual({ investment: 1_000_000, spending: 0 });
  });
});

describe("referenceAmount", () => {
  it("is zero with no deposits", () => {
    expect(referenceAmount([], TODAY, 3)).toEqual({ amount: 0, basis: "none", months: [] });
  });

  it("uses the current month when there is no complete month of history", () => {
    const r = referenceAmount(
      [
        { day: J(1405, 9, 1), amount: 4_000_000 },
        { day: J(1405, 9, 10), amount: 1_000_000 },
      ],
      TODAY,
      3,
    );
    expect(r).toEqual({ amount: 5_000_000, basis: "current", months: [{ year: 1405, month: 9 }] });
  });

  it("averages only the complete months since history started", () => {
    // History starts in Aban: one complete month; the current month is ignored.
    expect(
      referenceAmount(
        [
          { day: J(1405, 8, 10), amount: 10_000_000 },
          { day: J(1405, 9, 2), amount: 5_000_000 },
        ],
        TODAY,
        3,
      ),
    ).toMatchObject({ amount: 10_000_000, basis: "complete", months: [{ year: 1405, month: 8 }] });

    // History starts in Mehr: two months.
    const two = referenceAmount(
      [
        { day: J(1405, 7, 20), amount: 9_000_000 },
        { day: J(1405, 8, 1), amount: 3_000_000 },
      ],
      TODAY,
      3,
    );
    expect(two.amount).toBe(6_000_000);
    expect(two.months).toHaveLength(2);
  });

  it("uses the last three complete months, ignoring older ones and counting empty months as zero", () => {
    const r = referenceAmount(
      [
        { day: J(1405, 3, 5), amount: 100_000_000 }, // Khordad: outside the window
        { day: J(1405, 6, 1), amount: 6_000_000 }, // Shahrivar
        { day: J(1405, 7, 30), amount: 9_000_000 }, // Mehr (last day)
        // Aban: nothing deposited
        { day: J(1405, 9, 1), amount: 50_000_000 }, // current month: ignored
      ],
      TODAY,
      3,
    );
    expect(r.amount).toBe(5_000_000);
    expect(r.months).toEqual([
      { year: 1405, month: 8 },
      { year: 1405, month: 7 },
      { year: 1405, month: 6 },
    ]);
  });

  it("assigns deposits by Jalali month boundaries", () => {
    const deposits = [
      { day: J(1405, 8, 30), amount: 7_000_000 }, // last day of Aban
      { day: J(1405, 9, 1), amount: 1_000_000 }, // first day of Azar (current)
    ];
    expect(referenceAmount(deposits, TODAY, 3).amount).toBe(7_000_000);
  });

  it("wraps across the Jalali new year", () => {
    const today = J(1405, 1, 15);
    const r = referenceAmount(
      [
        { day: J(1404, 11, 10), amount: 8_000_000 }, // Bahman
        { day: J(1404, 12, 29), amount: 4_000_000 }, // last day of Esfand 1404
      ],
      today,
      3,
    );
    expect(r.amount).toBe(6_000_000);
    expect(r.months).toEqual([
      { year: 1404, month: 12 },
      { year: 1404, month: 11 },
    ]);
  });

  it("honours the configured number of months and ignores future-dated deposits", () => {
    const deposits = [
      { day: J(1405, 7, 1), amount: 3_000_000 },
      { day: J(1405, 8, 1), amount: 9_000_000 },
      { day: J(1405, 9, 20), amount: 99_000_000 },
    ];
    expect(referenceAmount(deposits, TODAY, 1).amount).toBe(9_000_000);
    expect(referenceAmount(deposits, TODAY, 3).amount).toBe(6_000_000);
  });

  it("rounds the average to cents", () => {
    const r = referenceAmount(
      [
        { day: J(1405, 6, 1), amount: 1 },
        { day: J(1405, 7, 1), amount: 1 },
        { day: J(1405, 8, 1), amount: 0.01 },
      ],
      TODAY,
      3,
    );
    expect(r.amount).toBe(0.67);
  });
});

describe("funCoinCost", () => {
  it("charges only the amount above the baseline: (amount − baseline) / reference × 100 × 20", () => {
    expect(funCoinCost({ amount: 1_200_000, baseline: 200_000, referenceAmount: 20_000_000, coinsPerPercent: 20 })).toBe(100);
    expect(funCoinCost({ amount: 1_200_000, baseline: null, referenceAmount: 20_000_000, coinsPerPercent: 20 })).toBe(120);
  });

  it("is zero when the baseline covers the whole amount", () => {
    expect(funCoinCost({ amount: 500_000, baseline: 500_000, referenceAmount: 20_000_000, coinsPerPercent: 20 })).toBe(0);
  });

  it("uses the configurable coins per percent", () => {
    expect(funCoinCost({ amount: 1_000_000, referenceAmount: 20_000_000, coinsPerPercent: 10 })).toBe(50);
  });

  it("rounds to cents", () => {
    expect(funCoinCost({ amount: 333_333, referenceAmount: 10_000_000, coinsPerPercent: 20 })).toBe(66.67);
  });

  it("returns null without a reference amount", () => {
    expect(funCoinCost({ amount: 1_000, referenceAmount: 0, coinsPerPercent: 20 })).toBeNull();
  });
});

describe("coinValue", () => {
  it("gives the currency value of 1% and of one coin", () => {
    expect(coinValue(20_000_000, 20)).toEqual({ percent: 200_000, coin: 10_000 });
  });
});

describe("parseAmount and Rial/Toman conversion", () => {
  it("parses Persian/Arabic digits, separators and currency words", () => {
    expect(parseAmount("۱۲٬۵۰۰٬۰۰۰")).toBe(12_500_000);
    expect(parseAmount("١٢,٥٠٠")).toBe(12_500);
    expect(parseAmount("1,250,000 ریال")).toBe(1_250_000);
    expect(parseAmount("۱۲٫۵")).toBe(12.5);
    expect(parseAmount(4200)).toBe(4200);
  });

  it("understands negative notations", () => {
    expect(parseAmount("-۳۰۰")).toBe(-300);
    expect(parseAmount("۳۰۰-")).toBe(-300);
    expect(parseAmount("(500)")).toBe(-500);
    expect(parseAmount("−700")).toBe(-700);
  });

  it("returns null for empty or non-numeric values", () => {
    expect(parseAmount("")).toBeNull();
    expect(parseAmount("abc")).toBeNull();
    expect(parseAmount(null)).toBeNull();
    expect(parseAmount("1.2.3")).toBeNull();
  });

  it("converts Rial to Toman (÷10) and leaves Toman unchanged", () => {
    expect(toAppCurrency(12_500_000, "RIAL")).toBe(1_250_000);
    expect(toAppCurrency(15, "RIAL")).toBe(1.5);
    expect(toAppCurrency(12_500_000, "TOMAN")).toBe(12_500_000);
  });
});
