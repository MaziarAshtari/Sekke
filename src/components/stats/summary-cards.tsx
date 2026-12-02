import { AlarmClock, ArrowDown, ArrowUp, Briefcase, Coins, Hourglass, Minus } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { formatDuration, formatNumber, toFaDigits } from "@/lib/format";
import { axisToClock, percentChange, type PeriodSummary } from "@/lib/rules/stats";
import { cn } from "@/lib/utils";

type Trend = { text: string; tone: "good" | "bad" | "neutral"; direction: "up" | "down" | "flat" };

/** Percentage change; `higherIsBetter` decides the color. */
function changeTrend(current: number, previous: number, higherIsBetter: boolean): Trend {
  const pct = percentChange(current, previous);
  if (pct === null) return { text: previous === 0 && current === 0 ? "بدون تغییر" : "هفتهٔ قبل صفر", tone: "neutral", direction: current > 0 ? "up" : "flat" };
  if (Math.abs(pct) < 0.5) return { text: "بدون تغییر", tone: "neutral", direction: "flat" };
  const up = pct > 0;
  return {
    text: `${formatNumber(Math.abs(pct))}٪ ${up ? "بیشتر" : "کمتر"}`,
    tone: up === higherIsBetter ? "good" : "bad",
    direction: up ? "up" : "down",
  };
}

/** Wake-up difference in minutes; earlier counts as better. */
function wakeTrend(current: number | null, previous: number | null): Trend | null {
  if (current === null || previous === null) return null;
  const diff = Math.round(current - previous);
  if (diff === 0) return { text: "همان ساعت", tone: "neutral", direction: "flat" };
  return {
    text: `${formatDuration(Math.abs(diff))} ${diff < 0 ? "زودتر" : "دیرتر"}`,
    tone: diff < 0 ? "good" : "bad",
    direction: diff < 0 ? "down" : "up",
  };
}

const hours = (minutes: number) => `${formatNumber(minutes / 60, 1)} ساعت`;
const clock = (v: number | null) => (v === null ? "—" : toFaDigits(axisToClock(v)));

export function SummaryCards({ thisWeek, lastWeek }: { thisWeek: PeriodSummary; lastWeek: PeriodSummary }) {
  const cards = [
    {
      icon: Briefcase,
      label: "ساعت کار",
      value: hours(thisWeek.workMinutes),
      previous: hours(lastWeek.workMinutes),
      trend: changeTrend(thisWeek.workMinutes, lastWeek.workMinutes, true),
      tone: "text-cat-work",
    },
    {
      icon: Coins,
      label: "سکهٔ کسب‌شده",
      value: formatNumber(thisWeek.earned, 2),
      previous: formatNumber(lastWeek.earned, 2),
      trend: changeTrend(thisWeek.earned, lastWeek.earned, true),
      tone: "text-coin",
      extra: `خرج‌شده: ${formatNumber(thisWeek.spent, 2)}`,
    },
    {
      icon: Hourglass,
      label: "ساعت اتلاف",
      value: hours(thisWeek.wasteMinutes),
      previous: hours(lastWeek.wasteMinutes),
      trend: changeTrend(thisWeek.wasteMinutes, lastWeek.wasteMinutes, false),
      tone: "text-cat-waste",
    },
    {
      icon: AlarmClock,
      label: "میانگین بیداری",
      value: clock(thisWeek.avgWake),
      previous: clock(lastWeek.avgWake),
      trend: wakeTrend(thisWeek.avgWake, lastWeek.avgWake),
      tone: "text-cat-sleep",
    },
  ];
  return (
    <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
      {cards.map((c) => (
        <Card key={c.label} className="animate-in fade-in-0 slide-in-from-bottom-1 duration-300">
          <CardContent className="space-y-2 py-4">
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <c.icon className={cn("size-4", c.tone)} aria-hidden="true" />
              {c.label}
            </p>
            <p className={cn("tabular text-2xl font-extrabold md:text-3xl", c.tone)}>{c.value}</p>
            <div className="space-y-0.5 text-xs">
              {c.trend ? (
                <p
                  className={cn(
                    "flex items-center gap-1 font-medium",
                    c.trend.tone === "good" && "text-cat-work",
                    c.trend.tone === "bad" && "text-destructive",
                    c.trend.tone === "neutral" && "text-muted-foreground",
                  )}
                >
                  {c.trend.direction === "up" ? (
                    <ArrowUp className="size-3" aria-hidden="true" />
                  ) : c.trend.direction === "down" ? (
                    <ArrowDown className="size-3" aria-hidden="true" />
                  ) : (
                    <Minus className="size-3" aria-hidden="true" />
                  )}
                  {c.trend.text}
                </p>
              ) : null}
              <p className="text-muted-foreground">هفتهٔ قبل: {c.previous}</p>
              {c.extra ? <p className="text-muted-foreground">{c.extra}</p> : null}
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
