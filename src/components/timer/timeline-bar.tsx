import { CATEGORY_LABELS } from "@/lib/labels";
import { formatDuration, formatNumber } from "@/lib/format";
import { formatJalali } from "@/lib/time";
import type { Segment, TimelineCategory } from "@/lib/rules/timeline";
import { cn } from "@/lib/utils";

const BG: Record<TimelineCategory, string> = {
  WORK: "bg-cat-work",
  BREAK: "bg-cat-break",
  WASTE: "bg-cat-waste",
  SLEEP: "bg-cat-sleep",
  LEISURE: "bg-cat-leisure",
  UNLOGGED: "bg-cat-unlogged",
  FUTURE: "bg-transparent",
};

const LEGEND: Exclude<TimelineCategory, "FUTURE">[] = ["WORK", "BREAK", "WASTE", "SLEEP", "LEISURE", "UNLOGGED"];

/** 24-hour bar of the day, starting at 00:00 on the right (RTL). */
export function TimelineBar({
  segments,
  window,
  totals,
}: {
  segments: Segment[];
  window: { start: number; end: number };
  totals: Record<TimelineCategory, number>;
}) {
  const span = window.end - window.start;
  return (
    <div className="space-y-3">
      <div className="relative">
        <div className="flex h-9 w-full overflow-hidden rounded-xl bg-muted/40 ring-1 ring-border">
          {segments.map((s) => (
            <div
              key={`${s.category}-${s.start}`}
              className={cn("h-full transition-[width]", BG[s.category])}
              style={{ width: `${((s.end - s.start) / span) * 100}%` }}
              title={`${CATEGORY_LABELS[s.category as keyof typeof CATEGORY_LABELS] ?? ""} ${formatJalali(s.start, "HH:mm")}–${formatJalali(s.end, "HH:mm")}`}
            />
          ))}
        </div>
        <div className="relative mt-1 h-4 text-[10px] text-muted-foreground">
          {[0, 6, 12, 18, 24].map((h) => (
            <span
              key={h}
              className="absolute -translate-x-1/2 rtl:translate-x-1/2"
              style={{ insetInlineStart: `${(h / 24) * 100}%` }}
            >
              {formatNumber(h)}
            </span>
          ))}
        </div>
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
        {LEGEND.map((c) => (
          <li key={c} className="flex items-center gap-1.5">
            <span className={cn("size-2.5 rounded-full", BG[c])} />
            <span className="text-muted-foreground">{CATEGORY_LABELS[c]}</span>
            <span className="tabular font-medium">{formatDuration(totals[c])}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
