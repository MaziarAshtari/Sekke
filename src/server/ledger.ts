import "server-only";
import { Prisma, type LedgerReason } from "@/generated/prisma/client";
import { getDb, type DbOrTx } from "@/lib/db";
import { dayKeyOf, dayKeyToDbDate, type DayKey } from "@/lib/time";
import { writeAudit } from "@/server/audit";

export type LedgerInput = {
  delta: number;
  reason: LedgerReason;
  day?: DayKey;
  note?: string;
  sourceType?: string;
  sourceId?: string;
  dedupeKey?: string;
  correctsId?: bigint;
};

/** Round coin amounts to the 2 decimal places stored in the ledger. */
export function roundCoins(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Append a ledger row (and its audit row). Rows are never modified afterwards;
 * corrections are new rows with `correctsId` set.
 * Returns null when `dedupeKey` was already used (reward already granted).
 */
export async function appendLedger(db: DbOrTx, input: LedgerInput) {
  const delta = roundCoins(input.delta);
  if (delta === 0) return null;
  if (input.dedupeKey) {
    const existing = await db.ledgerEntry.findUnique({ where: { dedupeKey: input.dedupeKey } });
    if (existing) return null;
  }
  const row = await db.ledgerEntry.create({
    data: {
      delta: new Prisma.Decimal(delta),
      reason: input.reason,
      day: dayKeyToDbDate(input.day ?? dayKeyOf()),
      note: input.note,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      dedupeKey: input.dedupeKey,
      correctsId: input.correctsId,
    },
  });
  await writeAudit(db, { action: "CREATE", entityType: "LedgerEntry", entityId: row.id, after: row });
  return row;
}

/** Reverse a previous ledger row with a new correction row. */
export async function reverseLedgerEntry(db: DbOrTx, id: bigint, note?: string) {
  const original = await db.ledgerEntry.findUniqueOrThrow({ where: { id } });
  return appendLedger(db, {
    delta: -Number(original.delta),
    reason: "CORRECTION",
    note: note ?? `Reversal of ledger entry #${original.id}`,
    sourceType: original.sourceType ?? undefined,
    sourceId: original.sourceId ?? undefined,
    dedupeKey: `reverse:${original.id}`,
    correctsId: original.id,
  });
}

export async function getBalance(db: DbOrTx = getDb()): Promise<number> {
  const agg = await db.ledgerEntry.aggregate({ _sum: { delta: true } });
  return Number(agg._sum.delta ?? 0);
}

/** Coins earned (positive deltas) and spent (negative deltas) attributed to a day. */
export async function getDayTotals(day: DayKey, db: DbOrTx = getDb()) {
  const date = dayKeyToDbDate(day);
  const [earned, spent] = await Promise.all([
    db.ledgerEntry.aggregate({ _sum: { delta: true }, where: { day: date, delta: { gt: 0 } } }),
    db.ledgerEntry.aggregate({ _sum: { delta: true }, where: { day: date, delta: { lt: 0 } } }),
  ]);
  return {
    earned: Number(earned._sum.delta ?? 0),
    spent: -Number(spent._sum.delta ?? 0),
  };
}
