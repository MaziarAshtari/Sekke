/**
 * Money module and Blu reconciliation against a real (migrated) database.
 * Runs only when TEST_DATABASE_URL is set.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import pg from "pg";
import type { Decision } from "@/lib/rules/reconcile";
import { buildBluSampleXlsx } from "../fixtures/blu-statement";

const url = process.env.TEST_DATABASE_URL;
// 11 Azar 1405, after every fixture transaction.
const NOW = new Date("2026-12-02T09:00:00Z");

type Money = typeof import("@/server/money");
type Reconcile = typeof import("@/server/reconcile");
type Ledger = typeof import("@/server/ledger");

describe.skipIf(!url)("money and reconciliation", () => {
  let money: Money;
  let reconcile: Reconcile;
  let ledger: Ledger;
  let db: ReturnType<typeof import("@/lib/db")["getDb"]>;
  let client: pg.Client;
  let uploads: string;

  async function setBalance(target: number) {
    const current = await ledger.getBalance();
    await ledger.appendLedger(db, { delta: target - current, reason: "CORRECTION", note: "test balance" });
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.SESSION_SECRET ??= "test-only-session-secret-0123456789abcdef";
    uploads = await mkdtemp(path.join(os.tmpdir(), "sekke-test-uploads-"));
    process.env.UPLOAD_DIR = uploads;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    money = await import("@/server/money");
    reconcile = await import("@/server/reconcile");
    ledger = await import("@/server/ledger");
    db = (await import("@/lib/db")).getDb();
    client = new pg.Client({ connectionString: url });
    await client.connect();
  });

  afterAll(async () => {
    vi.useRealTimers();
    await db?.$disconnect();
    await client?.end();
    await rm(uploads, { recursive: true, force: true });
  });

  beforeEach(async () => {
    vi.setSystemTime(NOW);
    await client.query("DELETE FROM bank_transaction; DELETE FROM bank_import; DELETE FROM bank_column_mapping; DELETE FROM expense; DELETE FROM income;");
  });

  it("splits income with the configured ratio and freezes the split in the database", async () => {
    const income = await money.createIncome({ amount: 10_000_001, source: "salary", date: "2026-12-01" });
    expect(Number(income.investmentAmount)).toBe(5_000_000.5);
    expect(Number(income.spendingAmount)).toBe(5_000_000.5);
    await expect(client.query("UPDATE income SET investment_amount = 1 WHERE id = $1", [income.id])).rejects.toThrow(/frozen/);
    await expect(client.query("UPDATE income SET note = 'ok' WHERE id = $1", [income.id])).resolves.toBeTruthy();
  });

  it("tracks the spending account and pending vs invested amounts", async () => {
    await money.createIncome({ amount: 20_000_000, source: "salary", date: "2026-11-01" });
    await money.createEssential({ amount: 3_000_000, category: "RENT", date: "2026-11-02" });
    await money.recordInvestment({ amount: 4_000_000, date: "2026-11-03", description: "crypto" });
    const o = await money.getMoneyOverview("2026-12-02");
    expect(o.spendingBalance).toBe(7_000_000);
    expect(o.investment).toEqual({ allocated: 10_000_000, invested: 4_000_000, pending: 6_000_000 });
    // Aban 1405 is the only complete month of history.
    expect(o.reference).toMatchObject({ amount: 10_000_000, basis: "complete" });
    expect(o.reference.value).toEqual({ percent: 100_000, coin: 5_000 });
  });

  it("requires consent for coin debt, freezes the reference amount and refunds on delete", async () => {
    await money.createIncome({ amount: 40_000_000, source: "salary", date: "2026-11-01" }); // reference 20,000,000
    await setBalance(50);
    const input = { amount: 1_200_000, baseline: 200_000, description: "dinner", date: "2026-12-02", expectedCoins: 100, allowDebt: false };

    await expect(money.createFunPurchase({ ...input, expectedCoins: 90 })).rejects.toMatchObject({ code: "quote_changed", detail: { coins: 100 } });
    await expect(money.createFunPurchase(input)).rejects.toMatchObject({ code: "insufficient_balance", detail: { coins: 100, balance: 50 } });
    expect(await ledger.getBalance()).toBeCloseTo(50, 2);

    const res = await money.createFunPurchase({ ...input, allowDebt: true });
    expect(res.coins).toBe(100);
    expect(await ledger.getBalance()).toBeCloseTo(-50, 2);
    const e = await db.expense.findUniqueOrThrow({ where: { id: res.expense.id } });
    expect(Number(e.referenceAmount)).toBe(20_000_000);
    expect(Number(e.coinCost)).toBe(100);
    expect(e.coinsPerPercent).toBe(20);

    // A later income changes the reference amount, but not the frozen purchase.
    await money.createIncome({ amount: 100_000_000, source: "bonus", date: "2026-11-05" });
    await expect(client.query("UPDATE expense SET reference_amount = 1 WHERE id = $1", [e.id])).rejects.toThrow(/frozen/);

    await money.deleteMoneyEntry("expense", e.id);
    expect(await ledger.getBalance()).toBeCloseTo(50, 2);
    // The original charge stays; a compensating row references it; the deletion is audited.
    const charge = await db.ledgerEntry.findUniqueOrThrow({ where: { dedupeKey: `fun:${e.id}` } });
    expect(Number(charge.delta)).toBe(-100);
    const refund = await db.ledgerEntry.findFirstOrThrow({ where: { correctsId: charge.id } });
    expect(Number(refund.delta)).toBe(100);
    expect(refund.reason).toBe("CORRECTION");
    const audit = await db.auditLog.findFirstOrThrow({ where: { action: "DELETE", entityType: "Expense", entityId: e.id } });
    expect(audit.meta).toMatchObject({ refundLedgerId: refund.id.toString(), refundCoins: 100 });
  });

  it("allows deletion only until the entry's day locks (dayLockHours after it ends)", async () => {
    // NOW is 2 Dec 12:30 Tehran. 30 Nov locked at 2 Dec 00:00; 1 Dec locks at 3 Dec 00:00.
    const old = await money.createIncome({ amount: 1_000_000, source: "old", date: "2026-11-30" });
    const recent = await money.createEssential({ amount: 50_000, category: "FOOD", date: "2026-12-01" });
    await expect(money.deleteMoneyEntry("income", old.id)).rejects.toMatchObject({ code: "day_locked" });
    expect((await db.income.findUniqueOrThrow({ where: { id: old.id } })).deletedAt).toBeNull();
    expect((await money.listMoneyEntries()).find((x) => x.id === old.id)?.locked).toBe(true);

    expect((await money.listMoneyEntries()).find((x) => x.id === recent.id)?.locked).toBe(false);
    await money.deleteMoneyEntry("expense", recent.id);
    expect((await db.expense.findUniqueOrThrow({ where: { id: recent.id } })).deletedAt).not.toBeNull();

    // A fun purchase dated today becomes undeletable once its day locks.
    await money.createIncome({ amount: 40_000_000, source: "salary", date: "2026-12-01" });
    await setBalance(1000);
    const fun = await money.createFunPurchase({ amount: 100_000, baseline: null, description: "x", date: "2026-12-02", expectedCoins: 9.76, allowDebt: false }); // reference 20,500,000 (Azar so far)
    vi.setSystemTime(new Date("2026-12-03T21:00:00Z")); // 4 Dec 00:30 Tehran
    await expect(money.deleteMoneyEntry("expense", fun.expense.id)).rejects.toMatchObject({ code: "day_locked" });
    expect(await db.ledgerEntry.count({ where: { correctsId: { not: null }, sourceId: fun.expense.id } })).toBe(0);
  });

  it("refuses fun purchases without a reference amount", async () => {
    await expect(
      money.createFunPurchase({ amount: 1000, baseline: null, description: "x", date: "2026-12-02", expectedCoins: 0, allowDebt: true }),
    ).rejects.toMatchObject({ code: "no_reference" });
  });

  it("imports a Blu statement: matching, categorization, coin debt, file deletion and duplicate skipping", async () => {
    // Recorded before the import: the 850,000 grocery purchase, one day off the bank date.
    const grocery = await money.createEssential({ amount: 850_000, category: "FOOD", date: "2026-11-24" });
    await setBalance(30);

    const bytes = await buildBluSampleXlsx();
    const preview = await reconcile.storeUpload("blu-statement.xlsx", bytes);
    expect(preview.mapping).toMatchObject({ amountMode: "split", unit: "RIAL", headerRow: 3 });
    expect(await readdir(uploads)).toEqual([`${preview.id}.xlsx`]);

    const analysis = await reconcile.analyzeImport(preview.id, preview.mapping);
    expect(analysis.rows).toHaveLength(8);
    expect(analysis.errors).toHaveLength(1);
    const matched = analysis.rows.filter((r) => r.status === "matched");
    expect(matched).toHaveLength(1);
    expect(matched[0].match).toMatchObject({ id: grocery.id, type: "expense" });

    const byDesc = (d: string) => analysis.rows.filter((r) => r.description === d && r.status === "unmatched");
    const decisions: Record<string, Decision> = {};
    decisions[byDesc("واریز حقوق - شرکت نمونه")[0].key] = { category: "INCOME", source: "salary" };
    decisions[byDesc("خرید - رستوران نمونه")[0].key] = { category: "FUN", baseline: 200_000 };
    decisions[byDesc("انتقال به حساب دیگر")[0].key] = { category: "TRANSFER" };
    for (const r of byDesc("خرید - کافه نمونه")) decisions[r.key] = { category: "FUN" };
    decisions[byDesc("پرداخت قبض برق")[0].key] = { category: "ESSENTIAL", essentialCategory: "BILLS" };
    decisions[byDesc("واریز از حساب دیگر")[0].key] = { category: "TRANSFER" };

    const summary = await reconcile.previewImport(preview.id, preview.mapping, decisions);
    // Reference = this month's new spending deposit (20,000,000): 100 coins for the dinner, 15 per coffee.
    expect(summary.plan.reference.amount).toBe(20_000_000);
    expect(summary.plan.funCoins).toBe(130);
    expect(summary.counts).toEqual({ total: 8, duplicate: 0, matched: 1, unmatched: 7 });

    await expect(reconcile.commitImport(preview.id, preview.mapping, decisions, 100)).rejects.toMatchObject({ code: "quote_changed" });
    const result = await reconcile.commitImport(preview.id, preview.mapping, decisions, 130);
    expect(result).toEqual({ imported: 8, duplicates: 0, funCoins: 130 });
    expect(await ledger.getBalance()).toBeCloseTo(-100, 2);
    expect(await readdir(uploads)).toEqual([]);

    const incomes = await db.income.findMany({ where: { origin: "RECONCILIATION" } });
    expect(incomes.map((i) => [Number(i.amount), Number(i.spendingAmount)])).toEqual([[40_000_000, 20_000_000]]);
    expect(await db.bankTransaction.count({ where: { category: "TRANSFER" } })).toBe(2);
    expect(await db.bankTransaction.count({ where: { expenseId: grocery.id, matched: true } })).toBe(1);
    expect((await db.bankImport.findUniqueOrThrow({ where: { id: preview.id } })).status).toBe("COMPLETED");
    // Linked entries cannot be deleted.
    await expect(money.deleteMoneyEntry("expense", grocery.id)).rejects.toMatchObject({ code: "linked" });

    // The same statement again: the remembered mapping applies and every row is a duplicate.
    const again = await reconcile.storeUpload("blu-statement.xlsx", bytes);
    expect(again.mappingRemembered).toBe(true);
    const second = await reconcile.analyzeImport(again.id, again.mapping);
    expect(second.rows.every((r) => r.status === "duplicate")).toBe(true);
    expect(await reconcile.commitImport(again.id, again.mapping, {}, 0)).toEqual({ imported: 0, duplicates: 8, funCoins: 0 });
    expect(await db.bankTransaction.count()).toBe(8);

    // Changing the mapping (no description column, Toman unit) must not make old rows look new.
    const third = await reconcile.storeUpload("blu-statement.xlsx", bytes);
    const changed = { ...third.mapping, description: null, unit: "TOMAN" as const };
    const reanalyzed = await reconcile.analyzeImport(third.id, changed);
    expect(reanalyzed.rows.map((r) => r.status)).toEqual(Array(8).fill("duplicate"));
    await reconcile.cancelImport(third.id);
  });

  it("lets the user undo an automatic match so the row must be categorized", async () => {
    const grocery = await money.createEssential({ amount: 850_000, category: "FOOD", date: "2026-11-24" });
    await money.createIncome({ amount: 40_000_000, source: "salary", date: "2026-11-22" });
    await setBalance(0);
    const bytes = await buildBluSampleXlsx();
    const preview = await reconcile.storeUpload("blu-statement.xlsx", bytes);
    const analysis = await reconcile.analyzeImport(preview.id, preview.mapping);
    // The salary row matches the recorded income; the grocery row matches the expense.
    const groceryRow = analysis.rows.find((r) => r.match?.id === grocery.id)!;
    expect(groceryRow.status).toBe("matched");

    const decisions: Record<string, Decision> = {};
    for (const r of analysis.rows) {
      if (r.status !== "unmatched") continue;
      decisions[r.key] = r.direction === "DEBIT" ? { category: "ESSENTIAL", essentialCategory: "OTHER" } : { category: "TRANSFER" };
    }
    // A key of a row that had no match is harmless and not counted as an undone match.
    const unmatch = [groceryRow.key, analysis.rows.find((r) => r.status === "unmatched")!.key];
    // Without a category for the unmatched row, confirming is refused.
    await expect(reconcile.commitImport(preview.id, preview.mapping, decisions, 0, unmatch)).rejects.toMatchObject({ code: "undecided" });

    decisions[groceryRow.key] = { category: "FUN" };
    const summary = await reconcile.previewImport(preview.id, preview.mapping, decisions, unmatch);
    expect(summary.counts.matched).toBe(1);
    // 850,000 / 20,000,000 × 100 × 20
    expect(summary.plan.fun).toEqual([{ key: groceryRow.key, amount: 850_000, baseline: null, coins: 85 }]);
    await reconcile.commitImport(preview.id, preview.mapping, decisions, 85, unmatch);

    const tx = await db.bankTransaction.findUniqueOrThrow({ where: { fingerprint: groceryRow.key }, include: { expense: true } });
    expect(tx.matched).toBe(false);
    expect(tx.category).toBe("FUN");
    expect(tx.expenseId).not.toBe(grocery.id);
    expect(await db.bankTransaction.count({ where: { expenseId: grocery.id } })).toBe(0);
    expect(await ledger.getBalance()).toBeCloseTo(-85, 2);
    const audit = await db.auditLog.findFirstOrThrow({ where: { entityType: "BankImport", entityId: preview.id, action: "UPDATE" }, orderBy: { id: "desc" } });
    expect(audit.meta).toMatchObject({ matchesUndone: 1 });
  });

  it("rejects files that are not .xlsx workbooks and cleans up cancelled imports", async () => {
    await expect(reconcile.storeUpload("statement.xlsx", Buffer.from("not a zip"))).rejects.toMatchObject({ code: "invalid_file" });
    await expect(reconcile.storeUpload("statement.csv", await buildBluSampleXlsx())).rejects.toMatchObject({ code: "invalid_file" });
    const p = await reconcile.storeUpload("a.xlsx", await buildBluSampleXlsx());
    await reconcile.cancelImport(p.id);
    expect(await readdir(uploads)).toEqual([]);
    expect((await db.bankImport.findUniqueOrThrow({ where: { id: p.id } })).status).toBe("CANCELLED");
  });
});
