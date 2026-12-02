import { describe, expect, it } from "vitest";
import { readSheet } from "read-excel-file/node";
import { parseJalaliInput, parseStatementDate, parseStatementTime } from "@/lib/jalali";
import { rowFingerprint } from "@/lib/rules/fingerprint";
import {
  detectHeaderRow,
  guessMapping,
  headersOf,
  matchRows,
  normalizeRows,
  planImport,
  resolveMapping,
  withOccurrences,
  type SheetRows,
  type StatementRow,
} from "@/lib/rules/reconcile";
import { buildBluSampleXlsx, FIXTURE_ROWS } from "../fixtures/blu-statement";

describe("Jalali statement dates", () => {
  it("parses Jalali dates with Persian, Arabic and ASCII digits", () => {
    expect(parseStatementDate("۱۴۰۵/۰۹/۱۱")).toBe("2026-12-02");
    expect(parseStatementDate("١٤٠٥/٠٩/١١")).toBe("2026-12-02");
    expect(parseStatementDate("1405-9-11")).toBe("2026-12-02");
    expect(parseStatementDate("1405.09.11")).toBe("2026-12-02");
  });

  it("accepts d/m/y, compact yyyymmdd and a trailing time", () => {
    expect(parseStatementDate("11/09/1405")).toBe("2026-12-02");
    expect(parseStatementDate("14050911")).toBe("2026-12-02");
    expect(parseStatementDate(14050911)).toBe("2026-12-02");
    expect(parseStatementDate("۱۴۰۵/۰۹/۱۱ ۱۴:۲۲")).toBe("2026-12-02");
  });

  it("accepts Gregorian text and spreadsheet date cells", () => {
    expect(parseStatementDate("2026/12/02")).toBe("2026-12-02");
    expect(parseStatementDate(new Date("2026-12-02T00:00:00Z"))).toBe("2026-12-02");
  });

  it("handles leap years and rejects impossible dates", () => {
    expect(parseStatementDate("1403/12/30")).toBe("2025-03-20"); // 1403 is a leap year
    expect(parseStatementDate("1404/12/30")).toBeNull();
    expect(parseStatementDate("1405/07/31")).toBeNull(); // Mehr has 30 days
    expect(parseStatementDate("1405/13/01")).toBeNull();
    expect(parseStatementDate("جمع")).toBeNull();
    expect(parseStatementDate("")).toBeNull();
  });

  it("parses the app's own Jalali inputs only", () => {
    expect(parseJalaliInput("۱۴۰۵/۰۹/۱۱")).toBe("2026-12-02");
    expect(parseJalaliInput("2026/12/02")).toBeNull();
  });

  it("normalizes times", () => {
    expect(parseStatementTime("۱۴:۲۲")).toBe("14:22");
    expect(parseStatementTime("9:05:07")).toBe("09:05:07");
    expect(parseStatementTime(0.5)).toBe("12:00:00");
    expect(parseStatementTime("25:00")).toBeNull();
  });
});

async function fixtureSheet(): Promise<SheetRows> {
  return (await readSheet(await buildBluSampleXlsx())) as SheetRows;
}

describe("Blu statement fixture", () => {
  it("detects the header row and guesses the mapping (split columns, Rial)", async () => {
    const rows = await fixtureSheet();
    const headerRow = detectHeaderRow(rows);
    expect(headerRow).toBe(3);
    const m = guessMapping(headersOf(rows, headerRow), headerRow);
    expect(m).toMatchObject({
      amountMode: "split",
      unit: "RIAL",
      date: { index: 1 },
      time: { index: 2 },
      description: { index: 3 },
      debit: { index: 4 },
      credit: { index: 5 },
      balance: { index: 6 },
    });
  });

  it("normalizes rows: Jalali dates, Persian digits, Rial → Toman, directions", async () => {
    const rows = await fixtureSheet();
    const m = guessMapping(headersOf(rows, 3), 3);
    const { rows: parsed, errors } = normalizeRows(rows, m);
    expect(parsed).toHaveLength(FIXTURE_ROWS.length);
    expect(parsed[0]).toEqual({
      rowNumber: 5,
      date: "2026-11-22",
      time: "09:12:44",
      description: "واریز حقوق - شرکت نمونه",
      amount: 40_000_000,
      direction: "CREDIT",
      balance: 41_200_000,
      rawAmount: 400_000_000,
      rawBalance: 412_000_000,
    });
    expect(parsed[1]).toMatchObject({ direction: "DEBIT", amount: 850_000 });
    // The totals line has an amount but no date.
    expect(errors).toEqual([{ rowNumber: FIXTURE_ROWS.length + 6, reason: "date" }]);
  });

  it("converts nothing when the statement is in Toman", async () => {
    const rows = await fixtureSheet();
    const m = { ...guessMapping(headersOf(rows, 3), 3), unit: "TOMAN" as const };
    expect(normalizeRows(rows, m).rows[1].amount).toBe(8_500_000);
  });

  it("re-applies a remembered mapping when columns move", async () => {
    const rows = await fixtureSheet();
    const saved = guessMapping(headersOf(rows, 3), 3);
    // Swap the withdrawal and deposit columns in a new file.
    const swapped = rows.map((r) => {
      const c = [...r];
      [c[4], c[5]] = [c[5] ?? null, c[4] ?? null];
      return c;
    });
    const { mapping, complete } = resolveMapping(saved, swapped);
    expect(complete).toBe(true);
    expect(mapping.debit?.index).toBe(5);
    expect(mapping.credit?.index).toBe(4);
    expect(normalizeRows(swapped, mapping).rows[1]).toMatchObject({ direction: "DEBIT", amount: 850_000 });
  });
});

describe("duplicate prevention (fingerprints)", () => {
  const row = (over: Partial<StatementRow> = {}): StatementRow => {
    const r = { rowNumber: 1, date: "2026-12-01", time: null, description: "خرید", amount: 150_000, direction: "DEBIT" as const, balance: null, ...over };
    return {
      rawAmount: (r.direction === "DEBIT" ? -10 : 10) * r.amount,
      rawBalance: r.balance === null ? null : r.balance * 10,
      ...r,
    };
  };
  const fps = (rows: StatementRow[]) => withOccurrences(rows).map((r) => rowFingerprint("blu", r.identity));

  it("is a stable SHA-256 hex digest", () => {
    const [a] = fps([row()]);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(fps([row()])[0]).toBe(a);
  });

  it("keeps two genuinely identical transactions distinct", () => {
    const [a, b] = fps([row(), row()]);
    expect(a).not.toBe(b);
  });

  it("gives overlapping statements the same fingerprints for shared rows", () => {
    const r1 = row({ date: "2026-11-30" });
    const r2 = row({ date: "2026-12-01", amount: 99 });
    const r3 = row({ date: "2026-12-02", description: "قبض" });
    const r4 = row({ date: "2026-12-03" });
    const first = new Set(fps([r1, r2, r3]));
    const second = fps([r2, r3, r4]);
    expect(second.filter((f) => first.has(f))).toHaveLength(2);
    expect(first.has(second[2])).toBe(false);
  });

  it("re-importing the same file yields only known fingerprints", async () => {
    const rows = (await readSheet(await buildBluSampleXlsx())) as SheetRows;
    const m = guessMapping(headersOf(rows, 3), 3);
    const once = fps(normalizeRows(rows, m).rows);
    const twice = fps(normalizeRows(rows, m).rows);
    expect(new Set(once).size).toBe(FIXTURE_ROWS.length);
    expect(twice).toEqual(once);
  });

  it("uses only date, time, signed amount and balance", () => {
    const base = fps([row({ time: "10:00", balance: 900_000 })])[0];
    expect(fps([row({ time: "10:00", balance: 900_000, description: "something else" })])[0]).toBe(base);
    expect(fps([row({ time: "10:01", balance: 900_000 })])[0]).not.toBe(base);
    expect(fps([row({ time: "10:00", balance: 900_001 })])[0]).not.toBe(base);
    expect(fps([row({ time: "10:00", balance: 900_000, amount: 150_001 })])[0]).not.toBe(base);
    // Same number, other direction.
    expect(fps([row({ time: "10:00", balance: 900_000, direction: "CREDIT" })])[0]).not.toBe(base);
    expect(fps([row({ time: "10:00", balance: 900_000, date: "2026-12-02" })])[0]).not.toBe(base);
  });

  it("does not change when the description column or the Rial/Toman selector changes", async () => {
    const rows = (await readSheet(await buildBluSampleXlsx())) as SheetRows;
    const original = guessMapping(headersOf(rows, 3), 3);
    const reference = fps(normalizeRows(rows, original).rows);
    const variants = [
      { ...original, description: null },
      { ...original, description: { index: 0, header: headersOf(rows, 3)[0] } },
      { ...original, unit: "TOMAN" as const },
      { ...original, unit: "TOMAN" as const, description: null },
    ];
    for (const mapping of variants) {
      const parsed = normalizeRows(rows, mapping).rows;
      expect(fps(parsed)).toEqual(reference);
    }
    // The unit still changes the stored amount; only the fingerprint ignores it.
    expect(normalizeRows(rows, variants[2]).rows[1].amount).toBe(8_500_000);
  });
});

describe("matchRows", () => {
  const r = (key: string, date: string, amount: number, direction: "DEBIT" | "CREDIT" = "DEBIT") => ({ key, date, amount, direction });
  const c = (id: string, date: string, amount: number, direction: "DEBIT" | "CREDIT" = "DEBIT", createdAt = 0) => ({ id, date, amount, direction, createdAt });

  it("matches the same amount within ±1 day", () => {
    const m = matchRows([r("a", "2026-12-02", 500), r("b", "2026-12-02", 700)], [c("x", "2026-12-01", 500), c("y", "2026-12-03", 700)]);
    expect(Object.fromEntries(m)).toEqual({ a: "x", b: "y" });
  });

  it("does not match two days apart, a different amount or the other direction", () => {
    const m = matchRows(
      [r("a", "2026-12-02", 500), r("b", "2026-12-02", 600), r("c", "2026-12-02", 800, "CREDIT")],
      [c("x", "2026-11-30", 500), c("y", "2026-12-02", 600.01), c("z", "2026-12-02", 800, "DEBIT")],
    );
    expect(m.size).toBe(0);
  });

  it("matches one-to-one", () => {
    const m = matchRows([r("a", "2026-12-02", 500), r("b", "2026-12-02", 500)], [c("x", "2026-12-02", 500)]);
    expect(m.size).toBe(1);
  });

  it("prefers exact dates over neighbouring rows", () => {
    const m = matchRows(
      [r("a", "2026-12-01", 500), r("b", "2026-12-02", 500)],
      [c("x", "2026-12-02", 500), c("y", "2026-11-30", 500)],
    );
    // "b" gets the exact-date entry even though "a" comes first; "a" then takes the ±1 day one.
    expect(m.get("b")).toBe("x");
    expect(m.get("a")).toBe("y");
  });

  it("works across month boundaries", () => {
    const m = matchRows([r("a", "2026-12-01", 500)], [c("x", "2026-11-30", 500)]);
    expect(m.get("a")).toBe("x");
  });
});

describe("planImport", () => {
  const base = { today: "2026-12-02", investmentRatio: 0.5, coinsPerPercent: 20, referenceMonths: 3 };
  const rows = [
    { key: "inc", date: "2026-11-22", amount: 40_000_000, direction: "CREDIT" as const, description: null },
    { key: "fun", date: "2026-11-24", amount: 1_200_000, direction: "DEBIT" as const, description: null },
    { key: "ess", date: "2026-11-23", amount: 850_000, direction: "DEBIT" as const, description: null },
    { key: "tr", date: "2026-11-26", amount: 5_000_000, direction: "DEBIT" as const, description: null },
  ];

  it("splits new incomes and prices fun rows with the reference amount including them", () => {
    const plan = planImport({
      ...base,
      unmatched: rows,
      deposits: [],
      decisions: {
        inc: { category: "INCOME" },
        fun: { category: "FUN", baseline: 200_000 },
        ess: { category: "ESSENTIAL", essentialCategory: "FOOD" },
        tr: { category: "TRANSFER" },
      },
    });
    expect(plan.missing).toEqual([]);
    expect(plan.incomes).toEqual([{ key: "inc", amount: 40_000_000, investment: 20_000_000, spending: 20_000_000 }]);
    // Only the current month exists, so the reference is this month's 20,000,000 deposit.
    expect(plan.reference).toMatchObject({ amount: 20_000_000, basis: "current" });
    expect(plan.fun).toEqual([{ key: "fun", amount: 1_200_000, baseline: 200_000, coins: 100 }]);
    expect(plan.funCoins).toBe(100);
    expect(plan.transfers).toHaveLength(1);
    expect(plan.noReference).toBe(false);
  });

  it("reports undecided rows, invalid categories and baselines above the amount", () => {
    const plan = planImport({
      ...base,
      unmatched: rows,
      deposits: [],
      decisions: { inc: { category: "ESSENTIAL", essentialCategory: "OTHER" }, fun: { category: "FUN", baseline: 2_000_000 } },
    });
    expect(plan.missing).toEqual(["ess", "tr"]);
    expect(plan.invalid).toEqual([
      { key: "inc", reason: "category" },
      { key: "fun", reason: "baseline" },
    ]);
  });

  it("flags fun rows that cannot be priced", () => {
    const plan = planImport({ ...base, unmatched: [rows[1]], deposits: [], decisions: { fun: { category: "FUN" } } });
    expect(plan.noReference).toBe(true);
  });
});
