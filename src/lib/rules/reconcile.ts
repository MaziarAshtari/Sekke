import { z } from "zod";
import { toEnDigits } from "@/lib/format";
import { parseStatementDate, parseStatementTime } from "@/lib/jalali";
import { addDays, type DayKey } from "@/lib/time";
import { funCoinCost, parseAmount, referenceAmount, splitIncome, toAppCurrency, toCents, type Deposit } from "@/lib/rules/money";

// ---------------------------------------------------------------------------
// Column mapping
// ---------------------------------------------------------------------------

const columnRef = z.object({ index: z.number().int().min(0).max(200), header: z.string().max(200) }).nullable();

export const columnMappingSchema = z
  .object({
    /** 0-based index of the header row in the sheet. */
    headerRow: z.number().int().min(0).max(200),
    date: columnRef,
    time: columnRef,
    description: columnRef,
    balance: columnRef,
    amountMode: z.enum(["single", "split"]),
    /** single mode: one signed column, negative = withdrawal. */
    amount: columnRef,
    /** split mode: separate withdrawal and deposit columns. */
    debit: columnRef,
    credit: columnRef,
    unit: z.enum(["RIAL", "TOMAN"]),
  })
  .refine((m) => m.date !== null, { message: "date column required", path: ["date"] })
  .refine((m) => (m.amountMode === "single" ? m.amount !== null : m.debit !== null && m.credit !== null), {
    message: "amount columns required",
    path: ["amountMode"],
  });

export type ColumnRef = z.infer<typeof columnRef>;
export type ColumnMapping = z.infer<typeof columnMappingSchema>;
export type MappingField = "date" | "time" | "description" | "balance" | "amount" | "debit" | "credit";

export const MAPPING_FIELDS: MappingField[] = ["date", "time", "description", "amount", "debit", "credit", "balance"];

export type Cell = string | number | boolean | Date | null;
export type SheetRows = Cell[][];

/** Header text for matching: Persian digits/letters unified, whitespace collapsed. */
export function normalizeText(value: unknown): string {
  if (value === null || value === undefined) return "";
  const s = value instanceof Date ? value.toISOString() : String(value);
  return toEnDigits(s)
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[\u200c\u200e\u200f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function headersOf(rows: SheetRows, headerRow: number): string[] {
  const width = Math.max(0, ...rows.slice(headerRow, headerRow + 50).map((r) => r.length));
  const header = rows[headerRow] ?? [];
  return Array.from({ length: width }, (_, i) => normalizeText(header[i]));
}

/** First row (within the first 30) with at least three text cells: the usual header row. */
export function detectHeaderRow(rows: SheetRows): number {
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const texts = rows[i].filter((c) => typeof c === "string" && normalizeText(c) !== "" && parseAmount(c) === null && !parseStatementDate(c));
    if (texts.length >= 3) return i;
  }
  return 0;
}

const GUESS: Record<MappingField, RegExp> = {
  date: /تاریخ|date/i,
  time: /ساعت|زمان|time/i,
  description: /شرح|توضیح|بابت|description|details|narration/i,
  debit: /برداشت|بدهکار|debit|withdraw/i,
  credit: /واریز|بستانکار|credit|deposit/i,
  balance: /مانده|موجودی|balance/i,
  amount: /مبلغ|amount/i,
};

/** Best-effort initial mapping from header names (Blu exports use Persian headers). */
export function guessMapping(headers: string[], headerRow: number): ColumnMapping {
  const used = new Set<number>();
  const find = (field: MappingField): ColumnRef => {
    const i = headers.findIndex((h, idx) => !used.has(idx) && GUESS[field].test(h));
    if (i < 0) return null;
    used.add(i);
    return { index: i, header: headers[i] };
  };
  // Order matters: "تاریخ" before "time" words, debit/credit before the generic amount.
  const date = find("date");
  const time = find("time");
  const debit = find("debit");
  const credit = find("credit");
  const balance = find("balance");
  const description = find("description");
  const amount = debit && credit ? null : find("amount");
  const unit = headers.some((h) => /تومان/.test(h)) && !headers.some((h) => /ریال/.test(h)) ? "TOMAN" : "RIAL";
  return {
    headerRow,
    date,
    time,
    description,
    balance,
    amountMode: debit && credit ? "split" : "single",
    amount,
    debit: debit && credit ? debit : null,
    credit: debit && credit ? credit : null,
    unit,
  };
}

/**
 * Re-apply a remembered mapping to a new file: each column is found again by its header text
 * (statements may reorder columns), falling back to the same position only if that header matches.
 */
export function resolveMapping(saved: ColumnMapping, rows: SheetRows): { mapping: ColumnMapping; complete: boolean } {
  const headers = headersOf(rows, saved.headerRow);
  const resolve = (ref: ColumnRef): ColumnRef => {
    if (!ref) return null;
    if (headers[ref.index] === ref.header) return ref;
    const i = headers.indexOf(ref.header);
    return i >= 0 ? { index: i, header: ref.header } : null;
  };
  const mapping: ColumnMapping = {
    ...saved,
    date: resolve(saved.date),
    time: resolve(saved.time),
    description: resolve(saved.description),
    balance: resolve(saved.balance),
    amount: resolve(saved.amount),
    debit: resolve(saved.debit),
    credit: resolve(saved.credit),
  };
  return { mapping, complete: columnMappingSchema.safeParse(mapping).success };
}

// ---------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------

export type Direction = "DEBIT" | "CREDIT";

export type StatementRow = {
  /** 1-based spreadsheet row number, for messages. */
  rowNumber: number;
  date: DayKey;
  time: string | null;
  description: string | null;
  /** Positive, in the app currency. */
  amount: number;
  direction: Direction;
  balance: number | null;
  /** Signed amount and balance exactly as printed (statement unit, Rial for Blu); used for fingerprints. */
  rawAmount: number;
  rawBalance: number | null;
};

export type RowError = { rowNumber: number; reason: "date" | "amount" | "both_directions" };

function cell(row: Cell[], ref: ColumnRef): Cell {
  return ref ? (row[ref.index] ?? null) : null;
}

function isBlank(c: Cell): boolean {
  return c === null || (typeof c === "string" && c.trim() === "");
}

/**
 * Turn sheet rows below the header into statement rows. Blank rows and rows without a date and
 * an amount (titles, totals) are skipped silently; rows with only one of them are reported.
 */
export function normalizeRows(rows: SheetRows, mapping: ColumnMapping): { rows: StatementRow[]; errors: RowError[] } {
  const out: StatementRow[] = [];
  const errors: RowError[] = [];
  for (let i = mapping.headerRow + 1; i < rows.length; i++) {
    const row = rows[i] ?? [];
    const rowNumber = i + 1;
    if (row.every(isBlank)) continue;

    const rawDate = cell(row, mapping.date);
    const date = parseStatementDate(rawDate);

    let signed: number | null = null;
    let conflict = false;
    if (mapping.amountMode === "single") {
      signed = parseAmount(cell(row, mapping.amount));
    } else {
      const debit = Math.abs(parseAmount(cell(row, mapping.debit)) ?? 0);
      const credit = Math.abs(parseAmount(cell(row, mapping.credit)) ?? 0);
      if (debit > 0 && credit > 0) conflict = true;
      else if (debit > 0) signed = -debit;
      else if (credit > 0) signed = credit;
    }
    const hasAmount = signed !== null && signed !== 0;

    if (!date && !hasAmount && !conflict) continue;
    if (conflict) {
      errors.push({ rowNumber, reason: "both_directions" });
      continue;
    }
    if (!date) {
      errors.push({ rowNumber, reason: "date" });
      continue;
    }
    if (!hasAmount) {
      // A dated row with a zero/empty amount (e.g. an opening-balance line) is not a transaction.
      if (signed === 0 || mapping.amountMode === "split") continue;
      errors.push({ rowNumber, reason: "amount" });
      continue;
    }

    const amount = toAppCurrency(Math.abs(signed!), mapping.unit);
    if (amount <= 0) continue;
    const rawBalance = parseAmount(cell(row, mapping.balance));
    const description = normalizeText(cell(row, mapping.description));
    out.push({
      rowNumber,
      date,
      time: parseStatementTime(cell(row, mapping.time)) ?? (typeof rawDate === "string" && /\d:\d/.test(rawDate) ? parseStatementTime(rawDate) : null),
      description: description || null,
      amount,
      direction: signed! < 0 ? "DEBIT" : "CREDIT",
      balance: rawBalance === null ? null : toAppCurrency(rawBalance, mapping.unit),
      rawAmount: signed!,
      rawBalance,
    });
  }
  return { rows: out, errors };
}

/**
 * Canonical text of a row for its fingerprint: normalized date, time, signed amount and balance
 * after the transaction, as printed on the statement (Rial for Blu). It deliberately ignores the
 * description and the Rial/Toman selector, so changing the mapping never makes old rows look new.
 * The occurrence number (1st, 2nd… identical row in the same file) is appended by the caller so
 * genuinely repeated transactions stay distinct while overlapping statements still match.
 */
export function rowIdentity(row: Pick<StatementRow, "date" | "time" | "rawAmount" | "rawBalance">): string {
  const hundredths = (n: number) => String(Math.round(n * 100));
  return [row.date, row.time ?? "", hundredths(row.rawAmount), row.rawBalance === null ? "" : hundredths(row.rawBalance)].join("|");
}

export function withOccurrences<T extends StatementRow>(rows: T[]): (T & { identity: string })[] {
  const seen = new Map<string, number>();
  return rows.map((r) => {
    const base = rowIdentity(r);
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return { ...r, identity: `${base}#${n}` };
  });
}

// ---------------------------------------------------------------------------
// Matching
// ---------------------------------------------------------------------------

export type MatchCandidate = {
  id: string;
  direction: Direction;
  date: DayKey;
  amount: number;
  /** Earlier-recorded entries win ties. */
  createdAt: number;
};

function dayDiff(a: DayKey, b: DayKey): number {
  for (const d of [0, 1, -1]) if (addDays(a, d) === b) return Math.abs(d);
  return Infinity;
}

/**
 * Match statement rows to recorded entries one-to-one: same direction, same amount (to the
 * cent) and a date at most one day apart. Exact-date candidates are preferred.
 * Returns row key → candidate id.
 */
export function matchRows<R extends { key: string; date: DayKey; amount: number; direction: Direction }>(
  rows: R[],
  candidates: MatchCandidate[],
): Map<string, string> {
  const result = new Map<string, string>();
  const used = new Set<string>();
  const sorted = [...candidates].sort((a, b) => a.createdAt - b.createdAt);
  // Exact dates first across all rows, then ±1 day, so a neighbouring row cannot steal an exact match.
  for (const maxDiff of [0, 1]) {
    for (const row of rows) {
      if (result.has(row.key)) continue;
      const cents = toCents(row.amount);
      const hit = sorted.find(
        (c) => !used.has(c.id) && c.direction === row.direction && toCents(c.amount) === cents && dayDiff(c.date, row.date) <= maxDiff,
      );
      if (hit) {
        used.add(hit.id);
        result.set(row.key, hit.id);
      }
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// Categorization plan
// ---------------------------------------------------------------------------

export const ESSENTIAL_CATEGORIES = ["RENT", "FOOD", "BILLS", "TRANSPORT", "OTHER"] as const;
export type EssentialCategoryKey = (typeof ESSENTIAL_CATEGORIES)[number];

export const decisionSchema = z.discriminatedUnion("category", [
  z.object({ category: z.literal("ESSENTIAL"), essentialCategory: z.enum(ESSENTIAL_CATEGORIES) }),
  z.object({ category: z.literal("FUN"), baseline: z.number().min(0).nullable().optional() }),
  z.object({ category: z.literal("INVESTMENT") }),
  z.object({ category: z.literal("INCOME"), source: z.string().trim().max(120).optional() }),
  z.object({ category: z.literal("TRANSFER") }),
]);
export type Decision = z.infer<typeof decisionSchema>;

export const DEBIT_CATEGORIES = ["ESSENTIAL", "FUN", "INVESTMENT", "TRANSFER"] as const;
export const CREDIT_CATEGORIES = ["INCOME", "TRANSFER"] as const;

export type PlanRow = { key: string; date: DayKey; amount: number; direction: Direction; description: string | null };

export type ImportPlan = {
  missing: string[];
  invalid: { key: string; reason: "category" | "baseline" }[];
  incomes: { key: string; amount: number; investment: number; spending: number }[];
  essential: { key: string; amount: number }[];
  investments: { key: string; amount: number }[];
  fun: { key: string; amount: number; baseline: number | null; coins: number }[];
  transfers: { key: string; amount: number; direction: Direction }[];
  /** Reference amount used to price fun rows (includes this import's new incomes). */
  reference: ReturnType<typeof referenceAmount>;
  funCoins: number;
  /** Fun rows exist but there is no reference amount to price them. */
  noReference: boolean;
};

/**
 * Work out what confirming an import will create for the unmatched rows. Fun withdrawals are
 * priced with today's reference amount, counting the incomes created by this same import.
 */
export function planImport(input: {
  unmatched: PlanRow[];
  decisions: Record<string, Decision | undefined>;
  deposits: Deposit[];
  today: DayKey;
  investmentRatio: number;
  coinsPerPercent: number;
  referenceMonths: number;
}): ImportPlan {
  const plan: Omit<ImportPlan, "reference" | "funCoins" | "noReference"> = {
    missing: [],
    invalid: [],
    incomes: [],
    essential: [],
    investments: [],
    fun: [],
    transfers: [],
  };
  const funRows: { row: PlanRow; baseline: number | null }[] = [];
  for (const row of input.unmatched) {
    const d = input.decisions[row.key];
    if (!d) {
      plan.missing.push(row.key);
      continue;
    }
    const allowed: readonly string[] = row.direction === "DEBIT" ? DEBIT_CATEGORIES : CREDIT_CATEGORIES;
    if (!allowed.includes(d.category)) {
      plan.invalid.push({ key: row.key, reason: "category" });
      continue;
    }
    switch (d.category) {
      case "INCOME":
        plan.incomes.push({ key: row.key, amount: row.amount, ...splitIncome(row.amount, input.investmentRatio) });
        break;
      case "ESSENTIAL":
        plan.essential.push({ key: row.key, amount: row.amount });
        break;
      case "INVESTMENT":
        plan.investments.push({ key: row.key, amount: row.amount });
        break;
      case "TRANSFER":
        plan.transfers.push({ key: row.key, amount: row.amount, direction: row.direction });
        break;
      case "FUN": {
        const baseline = d.baseline ?? null;
        if (baseline !== null && toCents(baseline) > toCents(row.amount)) plan.invalid.push({ key: row.key, reason: "baseline" });
        else funRows.push({ row, baseline });
        break;
      }
    }
  }

  const byKey = new Map(input.unmatched.map((r) => [r.key, r]));
  const deposits = [
    ...input.deposits,
    ...plan.incomes.map((i) => ({ day: byKey.get(i.key)!.date, amount: i.spending })),
  ];
  const reference = referenceAmount(deposits, input.today, input.referenceMonths);
  let funCents = 0;
  for (const { row, baseline } of funRows) {
    const coins = funCoinCost({ amount: row.amount, baseline, referenceAmount: reference.amount, coinsPerPercent: input.coinsPerPercent }) ?? 0;
    funCents += Math.round(coins * 100);
    plan.fun.push({ key: row.key, amount: row.amount, baseline, coins });
  }
  return { ...plan, reference, funCoins: funCents / 100, noReference: funRows.length > 0 && !(reference.amount > 0) };
}
