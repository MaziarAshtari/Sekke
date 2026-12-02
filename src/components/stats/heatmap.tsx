import { formatDuration, formatNumber, toFaDigits } from "@/lib/format";
import { HEAT_THRESHOLDS_HOURS, type Heatmap } from "@/lib/rules/stats";
import { formatJalaliDay } from "@/lib/time";
import { cn } from "@/lib/utils";
import { HeatmapScroller } from "./heatmap-scroller";

const LEVEL_BG = ["bg-muted", "bg-cat-work/25", "bg-cat-work/50", "bg-cat-work/75", "bg-cat-work"] as const;
const JALALI_MONTHS = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"];
// Saturday-first rows; only every other row is labeled to keep the column narrow.
const WEEKDAYS = ["ش", "", "د", "", "چ", "", "ج"];

function levelLabel(level: number) {
  if (level === 0) return "بدون کار";
  if (level === LEVEL_BG.length - 1) return `${formatNumber(HEAT_THRESHOLDS_HOURS[2])} ساعت و بیشتر`;
  return `کمتر از ${formatNumber(HEAT_THRESHOLDS_HOURS[level - 1])} ساعت`;
}

/** GitHub-style grid of WORK hours for one Jalali year. Weeks run right to left (RTL). */
export function YearHeatmap({ heatmap, today }: { heatmap: Heatmap; today: string }) {
  const monthAt = new Map(heatmap.months.map((m) => [m.week, m.month]));
  return (
    <div className="space-y-3">
      <HeatmapScroller label="نقشهٔ حرارتی ساعت‌های کار؛ برای دیدن همهٔ هفته‌ها افقی پیمایش کنید">
        <div className="inline-flex gap-[3px]" role="img" aria-label={`ساعت‌های کار در هر روز سال ${toFaDigits(heatmap.year)}`}>
          <div className="me-1 grid grid-rows-[1rem_repeat(7,0.75rem)] gap-[3px] text-[10px] text-muted-foreground">
            <span />
            {WEEKDAYS.map((d, i) => (
              <span key={i} className="leading-3">
                {d}
              </span>
            ))}
          </div>
          {heatmap.weeks.map((week, w) => (
            <div key={w} className="grid grid-rows-[1rem_repeat(7,0.75rem)] gap-[3px]">
              <span className="relative text-[10px] text-muted-foreground">
                {monthAt.has(w) ? (
                  <span className="absolute start-0 top-0 whitespace-nowrap">{JALALI_MONTHS[monthAt.get(w)! - 1]}</span>
                ) : null}
              </span>
              {week.map((cell, d) =>
                cell ? (
                  <span
                    key={cell.day}
                    title={
                      cell.future
                        ? formatJalaliDay(cell.day, "EEEE d MMMM")
                        : `${formatJalaliDay(cell.day, "EEEE d MMMM")}: ${cell.minutes > 0 ? formatDuration(cell.minutes) : "بدون کار"}`
                    }
                    data-today={cell.day === today ? "" : undefined}
                    className={cn(
                      "size-3 rounded-[3px]",
                      cell.future ? "bg-muted/40" : LEVEL_BG[cell.level],
                      cell.day === today && "ring-1 ring-foreground/70",
                    )}
                  />
                ) : (
                  <span key={`pad-${d}`} className="size-3" />
                ),
              )}
            </div>
          ))}
        </div>
      </HeatmapScroller>
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
        <p>
          {formatNumber(heatmap.activeDays)} روز کار · مجموع {formatNumber(heatmap.totalMinutes / 60, 1)} ساعت
          {heatmap.best ? ` · بهترین روز ${formatJalaliDay(heatmap.best.day, "d MMMM")} (${formatDuration(heatmap.best.minutes)})` : ""}
        </p>
        <ul className="flex items-center gap-1" aria-label="راهنمای رنگ‌ها">
          <li aria-hidden="true">کمتر</li>
          {LEVEL_BG.map((bg, i) => (
            <li key={bg} className={cn("size-3 rounded-[3px]", bg)} title={levelLabel(i)}>
              <span className="sr-only">{levelLabel(i)}</span>
            </li>
          ))}
          <li aria-hidden="true">بیشتر</li>
        </ul>
      </div>
    </div>
  );
}
