import "server-only";
import { Prisma, type LedgerReason } from "@/generated/prisma/client";
import { getDb, type DbOrTx } from "@/lib/db";
import { dayKeyOf, dayKeyToDbDate, dbDateToDayKey, type DayKey } from "@/lib/time";
import { dayWindow } from "@/lib/rules/manual";
import { groupLedgerRows, ledgerGroupKey, type LedgerRowDTO } from "@/lib/rules/ledger-groups";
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

type LedgerRow = Awaited<ReturnType<ReturnType<typeof getDb>["ledgerEntry"]["findFirstOrThrow"]>>;

function toRowDTO(r: LedgerRow): LedgerRowDTO {
  return {
    id: r.id.toString(),
    createdAt: r.createdAt.getTime(),
    day: dbDateToDayKey(r.day),
    delta: Number(r.delta),
    reason: r.reason,
    note: r.note,
    sourceType: r.sourceType,
    sourceId: r.sourceId,
    correctsId: r.correctsId?.toString() ?? null,
  };
}

async function leisureSpans(db: DbOrTx, rows: LedgerRowDTO[]) {
  const ids = [...new Set(rows.filter((r) => ledgerGroupKey(r).startsWith("leisure:")).map((r) => r.sourceId!))];
  const entries = ids.length
    ? await db.timeEntry.findMany({ where: { id: { in: ids } }, select: { id: true, startedAt: true, endedAt: true } })
    : [];
  return new Map(entries.map((e) => [e.id, { start: e.startedAt.getTime(), end: e.endedAt?.getTime() ?? null }]));
}

// Same key as ledgerGroupKey(), in SQL, so pagination counts display rows.
const GROUP_KEY_SQL = Prisma.sql`CASE WHEN reason = 'LEISURE' AND source_type = 'TimeEntry' AND source_id IS NOT NULL
  THEN 'leisure:' || source_id ELSE 'row:' || id::text END`;

/** One page of the ledger for display, with each leisure session folded into one group. */
export async function listLedgerGroups(page: number, pageSize: number, now: number = Date.now(), db: DbOrTx = getDb()) {
  const [keys, countRows] = await Promise.all([
    db.$queryRaw<{ key: string }[]>`
      SELECT ${GROUP_KEY_SQL} AS key, MAX(id) AS last_id FROM ledger_entry
      GROUP BY 1 ORDER BY last_id DESC LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`,
    db.$queryRaw<{ n: bigint }[]>`SELECT COUNT(DISTINCT ${GROUP_KEY_SQL}) AS n FROM ledger_entry`,
  ]);
  const rowIds = keys.filter((k) => k.key.startsWith("row:")).map((k) => BigInt(k.key.slice("row:".length)));
  const leisureIds = keys.filter((k) => k.key.startsWith("leisure:")).map((k) => k.key.slice("leisure:".length));
  const rows =
    rowIds.length || leisureIds.length
      ? await db.ledgerEntry.findMany({
          where: {
            OR: [{ id: { in: rowIds } }, { reason: "LEISURE", sourceType: "TimeEntry", sourceId: { in: leisureIds } }],
          },
        })
      : [];
  const dtos = rows.map(toRowDTO);
  const groups = groupLedgerRows(dtos, await leisureSpans(db, dtos), now);
  // Keep the SQL page order (newest row id first).
  const order = new Map(keys.map((k, i) => [k.key, i]));
  groups.sort((a, b) => order.get(a.key)! - order.get(b.key)!);
  return { groups, total: Number(countRows[0]?.n ?? 0) };
}

/** A day's ledger rows for display; leisure sessions are folded and their minutes clipped to the day. */
export async function listDayLedgerGroups(day: DayKey, now: number = Date.now(), db: DbOrTx = getDb()) {
  const rows = await db.ledgerEntry.findMany({ where: { day: dayKeyToDbDate(day) } });
  const dtos = rows.map(toRowDTO);
  return groupLedgerRows(dtos, await leisureSpans(db, dtos), now, dayWindow(day));
}
