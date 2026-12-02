import { MINUTE } from "@/lib/rules/intervals";

/**
 * Display grouping of ledger rows. The ledger keeps one row per leisure settlement (every
 * ~30 s); the UI folds all rows of one leisure session into a single expandable row.
 */

export type LedgerRowDTO = {
  id: string;
  createdAt: number;
  day: string;
  delta: number;
  reason: string;
  note: string | null;
  sourceType: string | null;
  sourceId: string | null;
  correctsId: string | null;
};

export type LeisureSpan = { start: number; end: number | null };

export type LedgerGroup =
  | { kind: "single"; key: string; row: LedgerRowDTO }
  | {
      kind: "leisure";
      key: string;
      entryId: string;
      rows: LedgerRowDTO[];
      /** Sum of the grouped deltas (negative). */
      total: number;
      /** Leisure minutes of the session (clipped to `window` when given); null if unknown. */
      minutes: number | null;
      running: boolean;
      /** Newest row time, used for ordering and display. */
      lastAt: number;
    };

/** Grouping key: one per leisure session, otherwise one per row. */
export function ledgerGroupKey(row: Pick<LedgerRowDTO, "id" | "reason" | "sourceType" | "sourceId">): string {
  return row.reason === "LEISURE" && row.sourceType === "TimeEntry" && row.sourceId ? `leisure:${row.sourceId}` : `row:${row.id}`;
}

/**
 * Group rows (any order) and return groups newest first. Rows of a leisure session become one
 * group whose rows are oldest first.
 */
export function groupLedgerRows(
  rows: LedgerRowDTO[],
  spans: Map<string, LeisureSpan>,
  now: number,
  window?: { start: number; end: number },
): LedgerGroup[] {
  const byKey = new Map<string, LedgerRowDTO[]>();
  for (const r of rows) {
    const key = ledgerGroupKey(r);
    const list = byKey.get(key) ?? [];
    list.push(r);
    byKey.set(key, list);
  }
  const groups: LedgerGroup[] = [];
  for (const [key, list] of byKey) {
    if (!key.startsWith("leisure:")) {
      groups.push({ kind: "single", key, row: list[0] });
      continue;
    }
    const entryId = key.slice("leisure:".length);
    const sorted = [...list].sort((a, b) => a.createdAt - b.createdAt || Number(a.id) - Number(b.id));
    const span = spans.get(entryId);
    let minutes: number | null = null;
    if (span) {
      let start = span.start;
      let end = span.end ?? now;
      if (window) {
        start = Math.max(start, window.start);
        end = Math.min(end, window.end);
      }
      minutes = Math.max(0, end - start) / MINUTE;
    }
    groups.push({
      kind: "leisure",
      key,
      entryId,
      rows: sorted,
      total: Math.round(sorted.reduce((s, r) => s + r.delta, 0) * 100) / 100,
      minutes,
      running: span ? span.end === null : false,
      lastAt: sorted[sorted.length - 1].createdAt,
    });
  }
  const at = (g: LedgerGroup) => (g.kind === "single" ? g.row.createdAt : g.lastAt);
  const id = (g: LedgerGroup) => Number(g.kind === "single" ? g.row.id : g.rows[g.rows.length - 1].id);
  return groups.sort((a, b) => at(b) - at(a) || id(b) - id(a));
}

type AuditLike = { action: string; entityType: string; after: unknown };

/** Leisure session id of an audit row that records the creation of a leisure charge. */
export function leisureChargeSource(row: AuditLike): string | null {
  if (row.action !== "CREATE" || row.entityType !== "LedgerEntry") return null;
  const a = row.after;
  if (typeof a !== "object" || a === null) return null;
  const r = a as Record<string, unknown>;
  return r.reason === "LEISURE" && r.sourceType === "TimeEntry" && typeof r.sourceId === "string" ? r.sourceId : null;
}

export type AuditItem<T> = { kind: "single"; row: T } | { kind: "leisure"; entryId: string; rows: T[]; total: number };

/** Fold consecutive audit rows that record charges of the same leisure session (order kept). */
export function foldLeisureAudits<T extends AuditLike>(rows: T[]): AuditItem<T>[] {
  const out: AuditItem<T>[] = [];
  for (const row of rows) {
    const source = leisureChargeSource(row);
    const last = out[out.length - 1];
    const delta = Number((row.after as Record<string, unknown> | null)?.delta ?? 0);
    if (source && last?.kind === "leisure" && last.entryId === source) {
      last.rows.push(row);
      last.total = Math.round((last.total + delta) * 100) / 100;
    } else if (source) {
      out.push({ kind: "leisure", entryId: source, rows: [row], total: delta });
    } else {
      out.push({ kind: "single", row });
    }
  }
  return out;
}

