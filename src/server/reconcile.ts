import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { readSheet } from "read-excel-file/node";
import { Prisma } from "@/generated/prisma/client";
import { getDb, type Tx } from "@/lib/db";
import { dayKeyOf, dayKeyToDbDate, dbDateToDayKey, type DayKey } from "@/lib/time";
import { rowFingerprint } from "@/lib/rules/fingerprint";
import {
  columnMappingSchema,
  detectHeaderRow,
  guessMapping,
  headersOf,
  matchRows,
  normalizeRows,
  planImport,
  resolveMapping,
  withOccurrences,
  type ColumnMapping,
  type Decision,
  type Direction,
  type ImportPlan,
  type RowError,
  type SheetRows,
} from "@/lib/rules/reconcile";
import { getBalance } from "@/server/ledger";
import { getSettings } from "@/server/settings";
import { writeAudit, toJsonSafe } from "@/server/audit";
import { createEssential, createIncome, insertFunExpense, recordInvestment, spendingDeposits } from "@/server/money";

export const BANK = "blu";
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
/** Unfinished imports (and their files) are discarded after this long. */
const PENDING_TTL_MS = 24 * 3600_000;
// Serializes import confirmations (pg advisory lock key, distinct from the timer lock).
const RECONCILE_LOCK_KEY = 0x5e33e_0004;

export type ReconcileErrorCode = "invalid_file" | "too_large" | "not_found" | "not_pending" | "invalid_mapping" | "undecided" | "no_reference" | "quote_changed";

export class ReconcileError extends Error {
  constructor(
    public code: ReconcileErrorCode,
    public detail?: { coins?: number },
  ) {
    super(code);
    this.name = "ReconcileError";
  }
}

/**
 * Statements live outside the repository: UPLOAD_DIR (a Docker volume in production) or the
 * OS temp directory. Files are deleted after a successful import.
 */
export function uploadDir(): string {
  // Runtime-only location; keep the build from tracing it into the standalone output.
  return path.resolve(/*turbopackIgnore: true*/ process.env.UPLOAD_DIR || path.join(os.tmpdir(), "sekke-uploads"));
}

function filePath(importId: string): string {
  // importId is a UUID generated here; never derived from the client's file name.
  return path.join(/*turbopackIgnore: true*/ uploadDir(), `${importId}.xlsx`);
}

async function deleteFile(importId: string) {
  await rm(filePath(importId), { force: true });
}

async function parseWorkbook(bytes: Buffer): Promise<SheetRows> {
  try {
    const rows = await readSheet(bytes);
    return rows as SheetRows;
  } catch {
    throw new ReconcileError("invalid_file");
  }
}

/** Remove abandoned imports and any stray files that do not belong to a live pending import. */
export async function sweepUploads(now: number = Date.now()) {
  const db = getDb();
  const stale = await db.bankImport.findMany({ where: { status: "PENDING", createdAt: { lt: new Date(now - PENDING_TTL_MS) } } });
  for (const imp of stale) await cancelImport(imp.id, "expired");
  const live = new Set((await db.bankImport.findMany({ where: { status: "PENDING" }, select: { id: true } })).map((i) => i.id));
  let files: string[] = [];
  try {
    files = await readdir(/*turbopackIgnore: true*/ uploadDir());
  } catch {
    return;
  }
  for (const f of files) {
    const id = f.replace(/\.xlsx$/, "");
    if (!live.has(id)) await rm(path.join(/*turbopackIgnore: true*/ uploadDir(), f), { force: true });
  }
}

export type ImportPreview = {
  id: string;
  fileName: string;
  /** First rows of the sheet as display text (for choosing the header row and columns). */
  sample: string[][];
  rowCount: number;
  mapping: ColumnMapping;
  /** True when the remembered mapping fits this file without changes. */
  mappingRemembered: boolean;
};

function displayCell(c: unknown): string {
  if (c === null || c === undefined) return "";
  if (c instanceof Date) return c.toISOString().slice(0, 10);
  return String(c).trim();
}

async function savedMapping(): Promise<ColumnMapping | null> {
  const row = await getDb().bankColumnMapping.findUnique({ where: { bank: BANK } });
  const parsed = columnMappingSchema.safeParse(row?.mapping);
  return parsed.success ? parsed.data : null;
}

function buildPreview(id: string, fileName: string, rows: SheetRows, saved: ColumnMapping | null): ImportPreview {
  let mapping: ColumnMapping;
  let remembered = false;
  if (saved) {
    const r = resolveMapping(saved, rows);
    mapping = r.complete ? r.mapping : guessMapping(headersOf(rows, detectHeaderRow(rows)), detectHeaderRow(rows));
    remembered = r.complete;
  } else {
    const headerRow = detectHeaderRow(rows);
    mapping = guessMapping(headersOf(rows, headerRow), headerRow);
  }
  return {
    id,
    fileName,
    sample: rows.slice(0, 40).map((r) => r.map(displayCell)),
    rowCount: rows.length,
    mapping,
    mappingRemembered: remembered,
  };
}

function safeFileName(name: string): string {
  const base = path.basename(name).replace(/[^\p{L}\p{N}._ -]/gu, "_").slice(0, 120);
  return base || "statement.xlsx";
}

/**
 * Store an uploaded statement and open a pending import. Only one import is pending at a time:
 * a new upload cancels the previous one.
 */
export async function storeUpload(fileName: string, bytes: Buffer): Promise<ImportPreview> {
  if (bytes.length > MAX_UPLOAD_BYTES) throw new ReconcileError("too_large");
  // .xlsx files are zip archives ("PK\x03\x04").
  if (!/\.xlsx$/i.test(fileName) || bytes.length < 4 || bytes.readUInt32LE(0) !== 0x04034b50) throw new ReconcileError("invalid_file");
  const rows = await parseWorkbook(bytes);
  if (rows.length === 0) throw new ReconcileError("invalid_file");

  await sweepUploads();
  const db = getDb();
  for (const p of await db.bankImport.findMany({ where: { status: "PENDING" }, select: { id: true } })) await cancelImport(p.id, "replaced");

  const id = randomUUID();
  await mkdir(uploadDir(), { recursive: true, mode: 0o700 });
  await writeFile(filePath(id), bytes, { mode: 0o600 });
  try {
    const name = safeFileName(fileName);
    await db.$transaction(async (tx) => {
      const imp = await tx.bankImport.create({ data: { id, fileName: name } });
      await writeAudit(tx, { action: "CREATE", entityType: "BankImport", entityId: id, after: imp, meta: { bytes: bytes.length } });
    });
    console.info(`[reconcile] Stored statement for import ${id} (${bytes.length} bytes)`);
    return buildPreview(id, name, rows, await savedMapping());
  } catch (err) {
    await deleteFile(id);
    throw err;
  }
}

async function pendingImport(id: string) {
  const imp = await getDb().bankImport.findUnique({ where: { id } });
  if (!imp) throw new ReconcileError("not_found");
  if (imp.status !== "PENDING") throw new ReconcileError("not_pending");
  return imp;
}

async function loadRows(id: string): Promise<SheetRows> {
  let bytes: Buffer;
  try {
    bytes = await readFile(filePath(id));
  } catch {
    throw new ReconcileError("not_found");
  }
  return parseWorkbook(bytes);
}

export async function getPendingImport() {
  return getDb().bankImport.findFirst({ where: { status: "PENDING" }, orderBy: { createdAt: "desc" } });
}

export async function loadImportPreview(id: string): Promise<ImportPreview> {
  const imp = await pendingImport(id);
  return buildPreview(imp.id, imp.fileName, await loadRows(id), await savedMapping());
}

export async function cancelImport(id: string, reason: "user" | "expired" | "replaced" = "user") {
  const db = getDb();
  await db.$transaction(async (tx) => {
    const before = await tx.bankImport.findUnique({ where: { id } });
    if (!before) throw new ReconcileError("not_found");
    if (before.status !== "PENDING") throw new ReconcileError("not_pending");
    const after = await tx.bankImport.update({ where: { id }, data: { status: "CANCELLED", completedAt: new Date() } });
    await writeAudit(tx, { action: "UPDATE", entityType: "BankImport", entityId: id, before, after, meta: { reason } });
  });
  await deleteFile(id);
}

// ---------------------------------------------------------------------------
// Analysis
// ---------------------------------------------------------------------------

export type AnalyzedRow = {
  key: string;
  rowNumber: number;
  date: DayKey;
  time: string | null;
  description: string | null;
  amount: number;
  direction: Direction;
  balance: number | null;
  status: "duplicate" | "matched" | "unmatched";
  match: { type: "expense" | "income"; id: string; kind: string; title: string | null; date: DayKey } | null;
};

export type Analysis = {
  rows: AnalyzedRow[];
  errors: RowError[];
  /** Rows whose automatic match was undone (keys in `unmatch` that really had a match). */
  undone: number;
};

/**
 * Parse, skip known rows and match the rest. `unmatch` lists row keys whose automatic match the user
 * undid: they become unmatched and need a category; the entry they matched stays unlinked.
 */
async function analyzeRows(rows: SheetRows, mapping: ColumnMapping, db: Tx | ReturnType<typeof getDb>, unmatch: ReadonlySet<string> = new Set()): Promise<Analysis> {
  const { rows: parsed, errors } = normalizeRows(rows, mapping);
  const withKeys = withOccurrences(parsed).map((r) => ({ ...r, key: rowFingerprint(BANK, r.identity) }));
  const keys = withKeys.map((r) => r.key);
  const existing = new Set(
    (await db.bankTransaction.findMany({ where: { fingerprint: { in: keys } }, select: { fingerprint: true } })).map((t) => t.fingerprint),
  );
  const fresh = withKeys.filter((r) => !existing.has(r.key));

  // Candidates: entries not yet linked to any bank row, within the statement's date range ±1 day.
  const dates = fresh.map((r) => r.date).sort();
  let candidates: { id: string; type: "expense" | "income"; kind: string; title: string | null; date: DayKey; amount: number; createdAt: number; direction: Direction }[] = [];
  if (dates.length > 0) {
    const range = { gte: dayKeyToDbDate(dates[0]), lte: dayKeyToDbDate(dates[dates.length - 1]) };
    const widen = (r: typeof range) => ({ gte: new Date(r.gte.getTime() - 86_400_000), lte: new Date(r.lte.getTime() + 86_400_000) });
    const [expenses, incomes] = await Promise.all([
      db.expense.findMany({ where: { deletedAt: null, date: widen(range), bankTransactions: { none: {} } } }),
      db.income.findMany({ where: { deletedAt: null, date: widen(range), bankTransactions: { none: {} } } }),
    ]);
    candidates = [
      ...expenses.map((e) => ({
        id: e.id,
        type: "expense" as const,
        kind: e.kind,
        title: e.description,
        date: dbDateToDayKey(e.date),
        amount: Number(e.amount),
        createdAt: e.createdAt.getTime(),
        direction: "DEBIT" as const,
      })),
      ...incomes.map((i) => ({
        id: i.id,
        type: "income" as const,
        kind: "INCOME",
        title: i.source,
        date: dbDateToDayKey(i.date),
        amount: Number(i.amount),
        createdAt: i.createdAt.getTime(),
        direction: "CREDIT" as const,
      })),
    ];
  }
  const matches = matchRows(fresh, candidates);
  const byId = new Map(candidates.map((c) => [c.id, c]));

  const undone = fresh.filter((r) => unmatch.has(r.key) && matches.has(r.key)).length;
  return {
    errors,
    undone,
    rows: withKeys.map((r) => {
      const matchId = unmatch.has(r.key) ? undefined : matches.get(r.key);
      const c = matchId ? byId.get(matchId)! : null;
      return {
        key: r.key,
        rowNumber: r.rowNumber,
        date: r.date,
        time: r.time,
        description: r.description,
        amount: r.amount,
        direction: r.direction,
        balance: r.balance,
        status: existing.has(r.key) ? "duplicate" : c ? "matched" : "unmatched",
        match: c ? { type: c.type, id: c.id, kind: c.kind, title: c.title, date: c.date } : null,
      };
    }),
  };
}

/** Apply a column mapping: parse rows, skip already-imported ones and match the rest. Remembers the mapping. */
export async function analyzeImport(id: string, mappingInput: unknown): Promise<Analysis> {
  const parsed = columnMappingSchema.safeParse(mappingInput);
  if (!parsed.success) throw new ReconcileError("invalid_mapping");
  await pendingImport(id);
  const rows = await loadRows(id);
  const analysis = await analyzeRows(rows, parsed.data, getDb());
  await getDb().bankColumnMapping.upsert({
    where: { bank: BANK },
    create: { bank: BANK, mapping: toJsonSafe(parsed.data)! },
    update: { mapping: toJsonSafe(parsed.data)! },
  });
  return analysis;
}

async function buildPlan(analysis: Analysis, decisions: Record<string, Decision | undefined>, db: Tx | ReturnType<typeof getDb>) {
  const today = dayKeyOf();
  const settings = await getSettings(today, db);
  return planImport({
    unmatched: analysis.rows.filter((r) => r.status === "unmatched"),
    decisions,
    deposits: await spendingDeposits(db),
    today,
    investmentRatio: settings.investmentRatio,
    coinsPerPercent: settings.coinsPerPercent,
    referenceMonths: settings.referenceMonths,
  });
}

export type PlanSummary = {
  plan: ImportPlan;
  balance: number;
  counts: { total: number; duplicate: number; matched: number; unmatched: number };
};

function summarize(analysis: Analysis, plan: ImportPlan, balance: number): PlanSummary {
  const count = (s: AnalyzedRow["status"]) => analysis.rows.filter((r) => r.status === s).length;
  return {
    plan,
    balance,
    counts: { total: analysis.rows.length, duplicate: count("duplicate"), matched: count("matched"), unmatched: count("unmatched") },
  };
}

/** What confirming would create, including the total coin debt of fun withdrawals. */
export async function previewImport(
  id: string,
  mappingInput: unknown,
  decisions: Record<string, Decision | undefined>,
  unmatch: string[] = [],
): Promise<PlanSummary> {
  const parsed = columnMappingSchema.safeParse(mappingInput);
  if (!parsed.success) throw new ReconcileError("invalid_mapping");
  await pendingImport(id);
  const db = getDb();
  const analysis = await analyzeRows(await loadRows(id), parsed.data, db, new Set(unmatch));
  const plan = await buildPlan(analysis, decisions, db);
  return summarize(analysis, plan, await getBalance(db));
}

/**
 * Confirm an import in one transaction: store every new row, link matches, create the entries for
 * categorized rows (incomes with their split, expenses, fun coin debt) and complete the import.
 * The statement file is deleted afterwards.
 */
export async function commitImport(
  id: string,
  mappingInput: unknown,
  decisions: Record<string, Decision | undefined>,
  expectedFunCoins: number,
  unmatch: string[] = [],
) {
  const parsed = columnMappingSchema.safeParse(mappingInput);
  if (!parsed.success) throw new ReconcileError("invalid_mapping");
  const sheet = await loadRows(id);

  const result = await getDb().$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${RECONCILE_LOCK_KEY})`;
      const before = await tx.bankImport.findUnique({ where: { id } });
      if (!before) throw new ReconcileError("not_found");
      if (before.status !== "PENDING") throw new ReconcileError("not_pending");

      const analysis = await analyzeRows(sheet, parsed.data, tx, new Set(unmatch));
      const plan = await buildPlan(analysis, decisions, tx);
      if (plan.missing.length > 0 || plan.invalid.length > 0) throw new ReconcileError("undecided");
      if (plan.noReference) throw new ReconcileError("no_reference");
      if (Math.abs(plan.funCoins - expectedFunCoins) > 0.005) throw new ReconcileError("quote_changed", { coins: plan.funCoins });

      const fun = new Map(plan.fun.map((f) => [f.key, f]));
      let imported = 0;
      const settings = await getSettings(dayKeyOf(), tx);

      for (const row of analysis.rows) {
        if (row.status === "duplicate") continue;
        const base = {
          importId: id,
          date: dayKeyToDbDate(row.date),
          time: row.time,
          amount: new Prisma.Decimal(row.amount.toFixed(2)),
          direction: row.direction,
          description: row.description,
          balance: row.balance === null ? null : new Prisma.Decimal(row.balance.toFixed(2)),
          fingerprint: row.key,
        };
        let link: { category: "ESSENTIAL" | "FUN" | "INVESTMENT" | "INCOME" | "TRANSFER"; matched: boolean; expenseId?: string; incomeId?: string };

        if (row.status === "matched" && row.match) {
          link =
            row.match.type === "income"
              ? { category: "INCOME", matched: true, incomeId: row.match.id }
              : { category: row.match.kind as "ESSENTIAL" | "FUN" | "INVESTMENT", matched: true, expenseId: row.match.id };
        } else {
          const d = decisions[row.key]!;
          const text = row.description;
          switch (d.category) {
            case "INCOME": {
              const created = await createIncome(
                { amount: row.amount, date: row.date, source: d.source || text?.slice(0, 120) || "واریز بانکی", note: text },
                { origin: "RECONCILIATION", tx },
              );
              link = { category: "INCOME", matched: false, incomeId: created.id };
              break;
            }
            case "ESSENTIAL": {
              const created = await createEssential(
                { amount: row.amount, date: row.date, description: text, category: d.essentialCategory },
                { origin: "RECONCILIATION", tx },
              );
              link = { category: "ESSENTIAL", matched: false, expenseId: created.id };
              break;
            }
            case "INVESTMENT": {
              const created = await recordInvestment({ amount: row.amount, date: row.date, description: text }, { origin: "RECONCILIATION", tx });
              link = { category: "INVESTMENT", matched: false, expenseId: created.id };
              break;
            }
            case "FUN": {
              const f = fun.get(row.key)!;
              const created = await insertFunExpense(tx, {
                amount: row.amount,
                date: row.date,
                description: text,
                baseline: f.baseline,
                coins: f.coins,
                referenceAmount: plan.reference.amount,
                coinsPerPercent: settings.coinsPerPercent,
                origin: "RECONCILIATION",
              });
              link = { category: "FUN", matched: false, expenseId: created.id };
              break;
            }
            case "TRANSFER":
              link = { category: "TRANSFER", matched: false };
              break;
          }
        }
        await tx.bankTransaction.create({ data: { ...base, ...link } });
        imported++;
      }

      const duplicates = analysis.rows.filter((r) => r.status === "duplicate").length;
      const after = await tx.bankImport.update({
        where: { id },
        data: { status: "COMPLETED", completedAt: new Date(), importedCount: imported, duplicateCount: duplicates },
      });
      await writeAudit(tx, {
        action: "UPDATE",
        entityType: "BankImport",
        entityId: id,
        before,
        after,
        meta: {
          matched: analysis.rows.filter((r) => r.status === "matched").length,
          incomes: plan.incomes.length,
          essential: plan.essential.length,
          fun: plan.fun.length,
          investments: plan.investments.length,
          transfers: plan.transfers.length,
          funCoins: plan.funCoins,
          referenceAmount: plan.reference.amount,
          skippedRowErrors: analysis.errors.length,
          matchesUndone: analysis.undone,
        },
      });
      return { imported, duplicates, funCoins: plan.funCoins };
    },
    { timeout: 60_000 },
  );

  try {
    await deleteFile(id);
  } catch (err) {
    // The sweep on the next upload retries; the import itself is complete.
    console.error(`[reconcile] Could not delete the statement of import ${id}`, err);
  }
  console.info(`[reconcile] Import ${id} completed: ${result.imported} rows stored, ${result.duplicates} duplicates skipped`);
  return result;
}

export async function listImports(limit = 10) {
  const rows = await getDb().bankImport.findMany({ where: { status: { not: "PENDING" } }, orderBy: { createdAt: "desc" }, take: limit });
  return rows.map((r) => ({
    id: r.id,
    fileName: r.fileName,
    status: r.status,
    importedCount: r.importedCount,
    duplicateCount: r.duplicateCount,
    createdAt: r.createdAt.getTime(),
  }));
}
