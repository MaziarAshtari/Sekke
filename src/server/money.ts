import "server-only";
import { Prisma, type EssentialCategory, type ExpenseKind } from "@/generated/prisma/client";
import { getDb, type DbOrTx, type Tx } from "@/lib/db";
import { dayKeyOf, dayKeyToDbDate, dbDateToDayKey, isDayLocked, type DayKey } from "@/lib/time";
import { coinValue, funCoinCost, referenceAmount, splitIncome, type Deposit } from "@/lib/rules/money";
import { appendLedger, getBalance, reverseLedgerEntry } from "@/server/ledger";
import { getSettings } from "@/server/settings";
import { writeAudit } from "@/server/audit";

export type MoneyErrorCode = "not_found" | "day_locked" | "no_reference" | "insufficient_balance" | "quote_changed" | "linked" | "invalid";

export class MoneyError extends Error {
  constructor(
    public code: MoneyErrorCode,
    public detail?: { coins?: number; balance?: number },
  ) {
    super(code);
    this.name = "MoneyError";
  }
}

const dec = (n: number) => new Prisma.Decimal(n.toFixed(2));

/** Spending-account deposits: the spending share of every income. */
export async function spendingDeposits(db: DbOrTx = getDb()): Promise<Deposit[]> {
  const rows = await db.income.findMany({ where: { deletedAt: null }, select: { date: true, spendingAmount: true } });
  return rows.map((r) => ({ day: dbDateToDayKey(r.date), amount: Number(r.spendingAmount) }));
}

export async function currentReference(today: DayKey = dayKeyOf(), db: DbOrTx = getDb()) {
  const [deposits, settings] = await Promise.all([spendingDeposits(db), getSettings(today, db)]);
  const ref = referenceAmount(deposits, today, settings.referenceMonths);
  return { ...ref, coinsPerPercent: settings.coinsPerPercent, value: coinValue(ref.amount, settings.coinsPerPercent) };
}

function assertPastOrToday(date: DayKey) {
  if (date > dayKeyOf()) throw new MoneyError("invalid");
}

export type IncomeInput = { amount: number; source: string; date: DayKey; note?: string | null };

/** Record an income, split with the investment ratio in effect today. */
export async function createIncome(input: IncomeInput, opts: { origin?: "MANUAL" | "RECONCILIATION"; tx?: Tx } = {}) {
  assertPastOrToday(input.date);
  const run = async (tx: Tx) => {
    const settings = await getSettings(dayKeyOf(), tx);
    const split = splitIncome(input.amount, settings.investmentRatio);
    const income = await tx.income.create({
      data: {
        date: dayKeyToDbDate(input.date),
        amount: dec(input.amount),
        source: input.source,
        note: input.note || null,
        origin: opts.origin ?? "MANUAL",
        investmentAmount: dec(split.investment),
        spendingAmount: dec(split.spending),
      },
    });
    await writeAudit(tx, { action: "CREATE", entityType: "Income", entityId: income.id, after: income, meta: { investmentRatio: settings.investmentRatio } });
    return income;
  };
  return opts.tx ? run(opts.tx) : getDb().$transaction(run);
}

type ExpenseBase = { amount: number; date: DayKey; description?: string | null };

async function insertExpense(
  tx: Tx,
  data: ExpenseBase & {
    kind: ExpenseKind;
    origin?: "MANUAL" | "RECONCILIATION";
    essentialCategory?: EssentialCategory;
    fun?: { baseline: number | null; coins: number; referenceAmount: number; coinsPerPercent: number };
  },
) {
  const expense = await tx.expense.create({
    data: {
      kind: data.kind,
      origin: data.origin ?? "MANUAL",
      date: dayKeyToDbDate(data.date),
      amount: dec(data.amount),
      description: data.description || null,
      essentialCategory: data.essentialCategory ?? null,
      baseline: data.fun?.baseline == null ? null : dec(data.fun.baseline),
      coinCost: data.fun ? dec(data.fun.coins) : null,
      referenceAmount: data.fun ? dec(data.fun.referenceAmount) : null,
      coinsPerPercent: data.fun?.coinsPerPercent ?? null,
    },
  });
  await writeAudit(tx, { action: "CREATE", entityType: "Expense", entityId: expense.id, after: expense });
  if (data.fun && data.fun.coins > 0) {
    await appendLedger(tx, {
      delta: -data.fun.coins,
      reason: data.origin === "RECONCILIATION" ? "RECONCILIATION" : "FUN_PURCHASE",
      sourceType: "Expense",
      sourceId: expense.id,
      dedupeKey: `fun:${expense.id}`,
      note: data.description?.slice(0, 120) || undefined,
    });
  }
  return expense;
}

export async function createEssential(input: ExpenseBase & { category: EssentialCategory }, opts: { origin?: "MANUAL" | "RECONCILIATION"; tx?: Tx } = {}) {
  assertPastOrToday(input.date);
  const run = (tx: Tx) => insertExpense(tx, { ...input, kind: "ESSENTIAL", essentialCategory: input.category, origin: opts.origin });
  return opts.tx ? run(opts.tx) : getDb().$transaction(run);
}

/** Record money actually moved into investments ("invested"). */
export async function recordInvestment(input: ExpenseBase, opts: { origin?: "MANUAL" | "RECONCILIATION"; tx?: Tx } = {}) {
  assertPastOrToday(input.date);
  const run = (tx: Tx) => insertExpense(tx, { ...input, kind: "INVESTMENT", origin: opts.origin });
  return opts.tx ? run(opts.tx) : getDb().$transaction(run);
}

/** Fun expense priced with an already-computed reference amount (used by reconciliation). */
export async function insertFunExpense(
  tx: Tx,
  input: ExpenseBase & { baseline: number | null; coins: number; referenceAmount: number; coinsPerPercent: number; origin: "MANUAL" | "RECONCILIATION" },
) {
  return insertExpense(tx, {
    ...input,
    kind: "FUN",
    fun: { baseline: input.baseline, coins: input.coins, referenceAmount: input.referenceAmount, coinsPerPercent: input.coinsPerPercent },
  });
}

export type FunPurchaseInput = ExpenseBase & {
  baseline: number | null;
  /** The cost shown to the user; a different server-side cost asks for a new confirmation. */
  expectedCoins: number;
  /** Explicit consent to go into coin debt. */
  allowDebt: boolean;
};

/**
 * Record a fun purchase. The coin cost uses the reference amount of today, which is frozen on the
 * purchase together with coinsPerPercent. Going below zero coins requires `allowDebt`.
 */
export async function createFunPurchase(input: FunPurchaseInput) {
  assertPastOrToday(input.date);
  if (input.baseline !== null && input.baseline > input.amount) throw new MoneyError("invalid");
  return getDb().$transaction(async (tx) => {
    const today = dayKeyOf();
    const ref = await currentReference(today, tx);
    const coins = funCoinCost({ amount: input.amount, baseline: input.baseline, referenceAmount: ref.amount, coinsPerPercent: ref.coinsPerPercent });
    if (coins === null) throw new MoneyError("no_reference");
    if (Math.abs(coins - input.expectedCoins) > 0.005) throw new MoneyError("quote_changed", { coins });
    const balance = await getBalance(tx);
    if (balance - coins < 0 && !input.allowDebt) throw new MoneyError("insufficient_balance", { coins, balance });
    const expense = await insertFunExpense(tx, {
      ...input,
      coins,
      referenceAmount: ref.amount,
      coinsPerPercent: ref.coinsPerPercent,
      origin: "MANUAL",
    });
    return { expense, coins, balanceAfter: balance - coins };
  });
}

/** True once the entry's day is read-only (same rule as time entries: `dayLockHours` after the day ends). */
export async function isMoneyDayLocked(date: DayKey, now: Date = new Date(), db: DbOrTx = getDb()) {
  const settings = await getSettings(date, db);
  return isDayLocked(date, settings.dayLockHours, now);
}

/**
 * Soft-delete a manually recorded entry while its day is unlocked. Entries linked to a bank
 * transaction cannot be deleted. A fun purchase's charge is never removed: a compensating
 * CORRECTION row refunds it. Every deletion is audited.
 */
export async function deleteMoneyEntry(type: "income" | "expense", id: string) {
  return getDb().$transaction(async (tx) => {
    const now = new Date();
    const row =
      type === "income"
        ? await tx.income.findFirst({ where: { id, deletedAt: null }, include: { _count: { select: { bankTransactions: true } } } })
        : await tx.expense.findFirst({ where: { id, deletedAt: null }, include: { _count: { select: { bankTransactions: true } } } });
    if (!row) throw new MoneyError("not_found");
    if (row._count.bankTransactions > 0) throw new MoneyError("linked");
    if (await isMoneyDayLocked(dbDateToDayKey(row.date), now, tx)) throw new MoneyError("day_locked");

    if (type === "income") {
      const after = await tx.income.update({ where: { id }, data: { deletedAt: now } });
      await writeAudit(tx, { action: "DELETE", entityType: "Income", entityId: id, before: row, after });
      return;
    }
    const after = await tx.expense.update({ where: { id }, data: { deletedAt: now } });
    const charge = await tx.ledgerEntry.findUnique({ where: { dedupeKey: `fun:${id}` } });
    const refund = charge ? await reverseLedgerEntry(tx, charge.id, "Refund of deleted fun purchase") : null;
    await writeAudit(tx, {
      action: "DELETE",
      entityType: "Expense",
      entityId: id,
      before: row,
      after,
      meta: refund ? { refundLedgerId: refund.id, refundCoins: Number(refund.delta) } : undefined,
    });
  });
}

export async function getMoneyOverview(today: DayKey = dayKeyOf(), db: DbOrTx = getDb()) {
  const [incomeAgg, spentAgg, investedAgg, ref, balance] = await Promise.all([
    db.income.aggregate({ where: { deletedAt: null }, _sum: { amount: true, investmentAmount: true, spendingAmount: true } }),
    db.expense.aggregate({ where: { deletedAt: null, kind: { in: ["ESSENTIAL", "FUN"] } }, _sum: { amount: true } }),
    db.expense.aggregate({ where: { deletedAt: null, kind: "INVESTMENT" }, _sum: { amount: true } }),
    currentReference(today, db),
    getBalance(db),
  ]);
  const allocated = Number(incomeAgg._sum.investmentAmount ?? 0);
  const invested = Number(investedAgg._sum.amount ?? 0);
  return {
    incomeTotal: Number(incomeAgg._sum.amount ?? 0),
    spendingBalance: Number(incomeAgg._sum.spendingAmount ?? 0) - Number(spentAgg._sum.amount ?? 0),
    investment: { allocated, invested, pending: allocated - invested },
    reference: ref,
    coinBalance: balance,
  };
}

export type MoneyEntryView = {
  id: string;
  type: "income" | "expense";
  kind: "INCOME" | ExpenseKind;
  origin: "MANUAL" | "RECONCILIATION";
  date: DayKey;
  amount: number;
  title: string | null;
  essentialCategory: EssentialCategory | null;
  note: string | null;
  investment: number | null;
  spending: number | null;
  baseline: number | null;
  coinCost: number | null;
  referenceAmount: number | null;
  linked: boolean;
  /** Day is read-only: the entry can no longer be deleted. */
  locked: boolean;
  createdAt: number;
};

export async function listMoneyEntries(limit = 60, db: DbOrTx = getDb()): Promise<MoneyEntryView[]> {
  const lockHours = (await getSettings(dayKeyOf(), db)).dayLockHours;
  const [incomes, expenses] = await Promise.all([
    db.income.findMany({
      where: { deletedAt: null },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      take: limit,
      include: { _count: { select: { bankTransactions: true } } },
    }),
    db.expense.findMany({
      where: { deletedAt: null },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      take: limit,
      include: { _count: { select: { bankTransactions: true } } },
    }),
  ]);
  const views: MoneyEntryView[] = [
    ...incomes.map((i) => ({
      id: i.id,
      type: "income" as const,
      kind: "INCOME" as const,
      origin: i.origin,
      date: dbDateToDayKey(i.date),
      amount: Number(i.amount),
      title: i.source,
      essentialCategory: null,
      note: i.note,
      investment: Number(i.investmentAmount),
      spending: Number(i.spendingAmount),
      baseline: null,
      coinCost: null,
      referenceAmount: null,
      linked: i._count.bankTransactions > 0,
      locked: isDayLocked(dbDateToDayKey(i.date), lockHours),
      createdAt: i.createdAt.getTime(),
    })),
    ...expenses.map((e) => ({
      id: e.id,
      type: "expense" as const,
      kind: e.kind,
      origin: e.origin,
      date: dbDateToDayKey(e.date),
      amount: Number(e.amount),
      title: e.description,
      essentialCategory: e.essentialCategory,
      note: null,
      investment: null,
      spending: null,
      baseline: e.baseline === null ? null : Number(e.baseline),
      coinCost: e.coinCost === null ? null : Number(e.coinCost),
      referenceAmount: e.referenceAmount === null ? null : Number(e.referenceAmount),
      linked: e._count.bankTransactions > 0,
      locked: isDayLocked(dbDateToDayKey(e.date), lockHours),
      createdAt: e.createdAt.getTime(),
    })),
  ];
  return views.sort((a, b) => (a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1)).slice(0, limit);
}
