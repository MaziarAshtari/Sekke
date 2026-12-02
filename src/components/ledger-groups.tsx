import { formatCoins, formatDuration, formatNumber, toFaDigits } from "@/lib/format";
import { formatJalali, formatJalaliDay } from "@/lib/time";
import { LEDGER_REASON_LABELS } from "@/lib/labels";
import type { LedgerGroup, LedgerRowDTO } from "@/lib/rules/ledger-groups";
import { cn } from "@/lib/utils";

function Delta({ value, className }: { value: number; className?: string }) {
  return (
    <span className={cn("tabular shrink-0 font-bold", value >= 0 ? "text-cat-work" : "text-cat-waste", className)} dir="ltr">
      {value >= 0 ? "+" : "−"}
      {formatCoins(Math.abs(value))}
    </span>
  );
}

function reasonLabel(reason: string) {
  return LEDGER_REASON_LABELS[reason as keyof typeof LEDGER_REASON_LABELS] ?? reason;
}

function SingleRow({ row, showDay }: { row: LedgerRowDTO; showDay: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="font-medium">
          {reasonLabel(row.reason)}
          {row.correctsId ? <span className="ms-2 text-xs text-muted-foreground">اصلاح #{toFaDigits(row.correctsId)}</span> : null}
        </p>
        <p className="truncate text-xs text-muted-foreground">
          {showDay ? `${formatJalaliDay(row.day, "d MMMM yyyy")} · ` : ""}
          {formatJalali(row.createdAt, "HH:mm")}
          {row.note ? ` · ${row.note}` : ""}
        </p>
      </div>
      <Delta value={row.delta} />
    </div>
  );
}

/**
 * Ledger rows for display. All settlement rows of one leisure session appear as a single row
 * (total minutes and coins) that expands to the individual ledger rows.
 */
export function LedgerGroupList({
  groups,
  showDay = true,
  className,
}: {
  groups: LedgerGroup[];
  showDay?: boolean;
  className?: string;
}) {
  return (
    <ul className={cn("divide-y divide-border", className)}>
      {groups.map((g) =>
        g.kind === "single" ? (
          <li key={g.key} className="px-4 py-3 md:px-6">
            <SingleRow row={g.row} showDay={showDay} />
          </li>
        ) : (
          <li key={g.key} className="px-4 py-3 md:px-6">
            <details className="group">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="flex items-center gap-2 font-medium">
                    <span className="size-2 rounded-full bg-cat-leisure" />
                    {reasonLabel("LEISURE")}
                    {g.minutes !== null ? <span className="text-sm font-normal">{formatDuration(g.minutes)}</span> : null}
                    {g.running ? <span className="text-xs font-normal text-cat-leisure">در جریان</span> : null}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {showDay ? `${formatJalaliDay(g.rows[0].day, "d MMMM yyyy")} · ` : ""}
                    {formatJalali(g.rows[0].createdAt, "HH:mm")}–{formatJalali(g.lastAt, "HH:mm")} ·{" "}
                    {formatNumber(g.rows.length)} ثبت
                    <span className="ms-1 inline-block transition-transform group-open:rotate-90">‹</span>
                  </p>
                </div>
                <Delta value={g.total} />
              </summary>
              <ul className="mt-2 space-y-1 rounded-lg bg-muted/50 p-3 text-xs">
                {g.rows.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-3">
                    <span className="text-muted-foreground">
                      {showDay ? `${formatJalaliDay(r.day, "d MMMM")} · ` : ""}
                      {formatJalali(r.createdAt, "HH:mm:ss")}
                      {r.note ? ` · ${r.note}` : ""}
                    </span>
                    <Delta value={r.delta} className="font-medium" />
                  </li>
                ))}
              </ul>
            </details>
          </li>
        ),
      )}
    </ul>
  );
}
