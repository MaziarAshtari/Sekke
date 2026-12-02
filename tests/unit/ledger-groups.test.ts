import { describe, expect, it } from "vitest";
import { foldLeisureAudits, groupLedgerRows, type LedgerRowDTO } from "@/lib/rules/ledger-groups";
import { leisureCheckAt } from "@/lib/rules/leisure";

const MIN = 60_000;
const T0 = 1_800_000_000_000;

function row(id: number, delta: number, reason = "LEISURE", sourceId: string | null = "e1", at = T0 + id * 30_000): LedgerRowDTO {
  return {
    id: String(id),
    createdAt: at,
    day: "2027-01-15",
    delta,
    reason,
    note: null,
    sourceType: sourceId ? "TimeEntry" : null,
    sourceId,
    correctsId: null,
  };
}

describe("ledger display grouping", () => {
  it("folds every charge of one leisure session into one group with totals", () => {
    const rows = [row(1, -0.5), row(2, 10, "SESSION", "w1"), row(3, -0.5), row(4, -0.25), row(5, -1, "LEISURE", "e2")];
    const spans = new Map([
      ["e1", { start: T0, end: T0 + 2.5 * MIN }],
      ["e2", { start: T0 + 3 * MIN, end: null }],
    ]);
    const groups = groupLedgerRows(rows, spans, T0 + 5 * MIN);
    expect(groups.map((g) => g.key)).toEqual(["leisure:e2", "leisure:e1", "row:2"]);
    const e1 = groups[1];
    expect(e1).toMatchObject({ kind: "leisure", total: -1.25, minutes: 2.5, running: false });
    expect(e1.kind === "leisure" && e1.rows.map((r) => r.id)).toEqual(["1", "3", "4"]);
    expect(groups[0]).toMatchObject({ kind: "leisure", minutes: 2, running: true });
  });

  it("clips minutes to a day window", () => {
    const spans = new Map([["e1", { start: T0, end: T0 + 60 * MIN }]]);
    const [g] = groupLedgerRows([row(1, -30)], spans, T0 + 90 * MIN, { start: T0 + 20 * MIN, end: T0 + 120 * MIN });
    expect(g).toMatchObject({ minutes: 40 });
  });

  it("folds consecutive leisure-charge audit rows only", () => {
    const audit = (id: number, sourceId: string | null, delta = -0.5) => ({
      id,
      action: "CREATE",
      entityType: "LedgerEntry",
      after: sourceId ? { reason: "LEISURE", sourceType: "TimeEntry", sourceId, delta: String(delta) } : { reason: "SESSION" },
    });
    const items = foldLeisureAudits([audit(6, "e1"), audit(5, "e1"), audit(4, null), audit(3, "e1"), audit(2, "e2", -1)]);
    expect(items.map((i) => (i.kind === "single" ? `s${i.row.id}` : `${i.entryId}x${i.rows.length}:${i.total}`))).toEqual([
      "e1x2:-1",
      "s4",
      "e1x1:-0.5",
      "e2x1:-1",
    ]);
  });
});

describe("forgotten leisure check", () => {
  it("is due after the configured time, counted from the last confirmation", () => {
    expect(leisureCheckAt({ startedAt: T0, lastConfirmedAt: null, afterMinutes: 180 })).toBe(T0 + 180 * MIN);
    expect(leisureCheckAt({ startedAt: T0, lastConfirmedAt: T0 + 200 * MIN, afterMinutes: 180 })).toBe(T0 + 380 * MIN);
  });
});
