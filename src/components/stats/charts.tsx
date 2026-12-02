"use client";

import { useReducedMotion } from "framer-motion";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatNumber, toFaDigits } from "@/lib/format";
import { axisToClock, STAT_CATEGORIES, type StatCategory } from "@/lib/rules/stats";
import { CATEGORY_LABELS } from "@/lib/labels";

/*
 * Recharts draws SVG, which ignores dir="rtl": the X axis is reversed so time runs from right
 * to left, and the main Y axis sits on the right. Colors are CSS variables, so the charts follow
 * the light/dark theme without re-rendering.
 */

export const CATEGORY_COLORS: Record<StatCategory, string> = {
  WORK: "var(--cat-work)",
  BREAK: "var(--cat-break)",
  WASTE: "var(--cat-waste)",
  SLEEP: "var(--cat-sleep)",
  LEISURE: "var(--cat-leisure)",
  UNLOGGED: "var(--cat-unlogged)",
};

// Secondary axes (balance, rate) use their line's color so the two scales are told apart.
const TICK = { fill: "var(--muted-foreground)", fontSize: 11 };
const GRID = "var(--border)";
const HEIGHT = 280;
// The chart frame is LTR for SVG positioning; the legend reads right to left like the page.
const LEGEND_STYLE = { direction: "rtl" as const, paddingTop: 4 };

type Labeled = { label: string; fullLabel: string };
// The part of Recharts' tooltip props the custom tooltips read.
type TooltipArgs = { active?: boolean; payload?: ReadonlyArray<{ payload?: unknown }> };

function useAnimate() {
  return !useReducedMotion();
}

function ChartFrame({ label, children }: { label: string; children: React.ReactElement }) {
  return (
    // The SVG is decorative for screen readers; the label summarizes what it shows.
    <div role="img" aria-label={label} className="w-full" style={{ height: HEIGHT }} dir="ltr">
      <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 320, height: HEIGHT }}>
        {children}
      </ResponsiveContainer>
    </div>
  );
}

type Row = { name: string; value: string; color?: string };

function TooltipBox({ title, rows, footer }: { title: string; rows: Row[]; footer?: string }) {
  return (
    <div dir="rtl" className="min-w-40 rounded-xl border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-lg">
      <p className="mb-1.5 font-bold">{title}</p>
      <ul className="space-y-1">
        {rows.map((r) => (
          <li key={r.name} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              {r.color ? <span className="size-2 rounded-full" style={{ background: r.color }} /> : null}
              {r.name}
            </span>
            <span className="tabular font-medium">{r.value}</span>
          </li>
        ))}
      </ul>
      {footer ? <p className="mt-1.5 border-t pt-1.5 text-muted-foreground">{footer}</p> : null}
    </div>
  );
}

function legendFormatter(value: string) {
  return <span className="px-1 text-xs text-muted-foreground">{value}</span>;
}

function hours(value: number) {
  return `${formatNumber(value, 1)} ساعت`;
}

// ---------------------------------------------------------------------------

export type HoursDatum = Labeled & Record<StatCategory, number>;

export function DailyHoursChart({ data }: { data: HoursDatum[] }) {
  const animate = useAnimate();
  return (
    <ChartFrame label="نمودار ستونی ساعت‌های هر روز به تفکیک دسته">
      <BarChart data={data} margin={{ top: 8, right: 4, left: 4, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke={GRID} />
        <XAxis dataKey="label" reversed tick={TICK} tickLine={false} axisLine={false} minTickGap={8} />
        <YAxis orientation="right" tick={TICK} tickLine={false} axisLine={false} width={32} domain={[0, 24]} ticks={[0, 6, 12, 18, 24]} tickFormatter={(v: number) => formatNumber(v)} />
        <Tooltip
          cursor={{ fill: "var(--muted)", opacity: 0.5 }}
          content={(p: TooltipArgs) => {
            const d = p.payload?.[0]?.payload as HoursDatum | undefined;
            if (!p.active || !d) return null;
            return (
              <TooltipBox
                title={d.fullLabel}
                rows={STAT_CATEGORIES.filter((c) => d[c] > 0).map((c) => ({ name: CATEGORY_LABELS[c], value: hours(d[c]), color: CATEGORY_COLORS[c] }))}
              />
            );
          }}
        />
        <Legend wrapperStyle={LEGEND_STYLE} formatter={legendFormatter} iconType="circle" iconSize={8} />
        {STAT_CATEGORIES.map((c, i) => (
          <Bar
            key={c}
            dataKey={c}
            name={CATEGORY_LABELS[c]}
            stackId="day"
            fill={CATEGORY_COLORS[c]}
            radius={i === STAT_CATEGORIES.length - 1 ? [4, 4, 0, 0] : 0}
            isAnimationActive={animate}
          />
        ))}
      </BarChart>
    </ChartFrame>
  );
}

// ---------------------------------------------------------------------------

export type CoinsDatum = Labeled & { earned: number; spent: number; balance: number | null };

export function CoinsChart({ data }: { data: CoinsDatum[] }) {
  const animate = useAnimate();
  // Spent coins are drawn below zero.
  const rows = data.map((d) => ({ ...d, spentNeg: -d.spent }));
  return (
    <ChartFrame label="نمودار سکه‌های کسب‌شده و خرج‌شده در هر روز و خط موجودی">
      <ComposedChart data={rows} margin={{ top: 8, right: 4, left: 4, bottom: 0 }} stackOffset="sign">
        <CartesianGrid vertical={false} stroke={GRID} />
        <XAxis dataKey="label" reversed tick={TICK} tickLine={false} axisLine={false} minTickGap={8} />
        <YAxis yAxisId="day" orientation="right" tick={TICK} tickLine={false} axisLine={false} width={40} tickFormatter={(v: number) => formatNumber(v)} />
        <YAxis yAxisId="balance" orientation="left" tick={{ ...TICK, fill: "var(--coin)" }} tickLine={false} axisLine={false} width={44} tickFormatter={(v: number) => formatNumber(v)} />
        <Tooltip
          cursor={{ fill: "var(--muted)", opacity: 0.5 }}
          content={(p: TooltipArgs) => {
            const d = p.payload?.[0]?.payload as CoinsDatum | undefined;
            if (!p.active || !d) return null;
            return (
              <TooltipBox
                title={d.fullLabel}
                rows={[
                  { name: "کسب‌شده", value: formatNumber(d.earned, 2), color: "var(--cat-work)" },
                  { name: "خرج‌شده", value: formatNumber(d.spent, 2), color: "var(--cat-waste)" },
                  ...(d.balance === null ? [] : [{ name: "موجودی پایان روز", value: formatNumber(d.balance, 2), color: "var(--coin)" }]),
                ]}
              />
            );
          }}
        />
        <Legend wrapperStyle={LEGEND_STYLE} formatter={legendFormatter} iconType="circle" iconSize={8} />
        <Bar yAxisId="day" dataKey="earned" name="کسب‌شده" stackId="c" fill="var(--cat-work)" radius={[4, 4, 0, 0]} isAnimationActive={animate} />
        <Bar yAxisId="day" dataKey="spentNeg" name="خرج‌شده" stackId="c" fill="var(--cat-waste)" radius={[0, 0, 4, 4]} isAnimationActive={animate} />
        <Line
          yAxisId="balance"
          dataKey="balance"
          name="موجودی"
          type="monotone"
          stroke="var(--coin)"
          strokeWidth={2.5}
          dot={false}
          connectNulls={false}
          isAnimationActive={animate}
        />
      </ComposedChart>
    </ChartFrame>
  );
}

// ---------------------------------------------------------------------------

export type SleepDatum = Labeled & {
  bed: number | null;
  wake: number | null;
  targetBed: number;
  targetWake: number;
  sleptMinutes: number | null;
};

const clock = (v: number) => toFaDigits(axisToClock(v));

export function SleepChart({ data }: { data: SleepDatum[] }) {
  const animate = useAnimate();
  const values = data.flatMap((d) => [d.bed, d.wake, d.targetBed, d.targetWake]).filter((v): v is number => v !== null);
  // Round the domain to whole hours with an hour of headroom.
  const min = Math.floor((Math.min(...values) - 30) / 60) * 60;
  const max = Math.ceil((Math.max(...values) + 30) / 60) * 60;
  const ticks: number[] = [];
  const step = max - min > 720 ? 180 : 120;
  for (let v = min; v <= max; v += step) ticks.push(v);
  return (
    <ChartFrame label="نمودار ساعت خواب و بیداری هر روز در مقایسه با ساعت‌های هدف">
      <LineChart data={data} margin={{ top: 8, right: 4, left: 4, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke={GRID} />
        <XAxis dataKey="label" reversed tick={TICK} tickLine={false} axisLine={false} minTickGap={8} />
        <YAxis orientation="right" tick={TICK} tickLine={false} axisLine={false} width={44} domain={[min, max]} ticks={ticks} tickFormatter={clock} />
        <Tooltip
          content={(p: TooltipArgs) => {
            const d = p.payload?.[0]?.payload as SleepDatum | undefined;
            if (!p.active || !d) return null;
            const rows: Row[] =
              d.bed === null || d.wake === null
                ? [{ name: "ثبت نشده", value: "—" }]
                : [
                    { name: "خواب", value: clock(d.bed), color: "var(--cat-sleep)" },
                    { name: "بیداری", value: clock(d.wake), color: "var(--coin)" },
                  ];
            return (
              <TooltipBox
                title={d.fullLabel}
                rows={rows}
                footer={`هدف: خواب ${clock(d.targetBed)} · بیداری ${clock(d.targetWake)}${
                  d.sleptMinutes ? ` · ${formatNumber(d.sleptMinutes / 60, 1)} ساعت خواب` : ""
                }`}
              />
            );
          }}
        />
        <Legend wrapperStyle={LEGEND_STYLE} formatter={legendFormatter} iconSize={10} />
        <Line dataKey="targetBed" name="هدف خواب" type="stepAfter" stroke="var(--cat-sleep)" strokeOpacity={0.6} strokeDasharray="5 4" dot={false} isAnimationActive={false} />
        <Line dataKey="targetWake" name="هدف بیداری" type="stepAfter" stroke="var(--coin)" strokeOpacity={0.6} strokeDasharray="5 4" dot={false} isAnimationActive={false} />
        <Line dataKey="bed" name="خواب" stroke="var(--cat-sleep)" strokeWidth={2.5} dot={{ r: 3 }} connectNulls isAnimationActive={animate} />
        <Line dataKey="wake" name="بیداری" stroke="var(--coin)" strokeWidth={2.5} dot={{ r: 3 }} connectNulls isAnimationActive={animate} />
      </LineChart>
    </ChartFrame>
  );
}

// ---------------------------------------------------------------------------

export type SessionsDatum = Labeled & { sessions: number; noSocialMedia: number; rate: number | null };

export function SessionsChart({ data }: { data: SessionsDatum[] }) {
  const animate = useAnimate();
  const rows = data.map((d) => ({ ...d, withSocial: d.sessions - d.noSocialMedia }));
  return (
    <ChartFrame label="نمودار تعداد جلسه‌های تمرکز هر روز و درصد جلسه‌های بدون شبکهٔ اجتماعی">
      <ComposedChart data={rows} margin={{ top: 8, right: 4, left: 4, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke={GRID} />
        <XAxis dataKey="label" reversed tick={TICK} tickLine={false} axisLine={false} minTickGap={8} />
        <YAxis yAxisId="n" orientation="right" allowDecimals={false} tick={TICK} tickLine={false} axisLine={false} width={28} tickFormatter={(v: number) => formatNumber(v)} />
        <YAxis yAxisId="rate" orientation="left" domain={[0, 100]} tick={{ ...TICK, fill: "var(--primary)" }} tickLine={false} axisLine={false} width={40} tickFormatter={(v: number) => `${formatNumber(v)}٪`} />
        <Tooltip
          cursor={{ fill: "var(--muted)", opacity: 0.5 }}
          content={(p: TooltipArgs) => {
            const d = p.payload?.[0]?.payload as SessionsDatum | undefined;
            if (!p.active || !d) return null;
            return (
              <TooltipBox
                title={d.fullLabel}
                rows={[
                  { name: "جلسه‌ها", value: formatNumber(d.sessions) },
                  { name: "بدون شبکهٔ اجتماعی", value: formatNumber(d.noSocialMedia), color: "var(--cat-work)" },
                  ...(d.rate === null ? [] : [{ name: "نرخ", value: `${formatNumber(d.rate)}٪`, color: "var(--primary)" }]),
                ]}
              />
            );
          }}
        />
        <Legend wrapperStyle={LEGEND_STYLE} formatter={legendFormatter} iconType="circle" iconSize={8} />
        <Bar yAxisId="n" dataKey="noSocialMedia" name="بدون شبکهٔ اجتماعی" stackId="s" fill="var(--cat-work)" isAnimationActive={animate} />
        <Bar yAxisId="n" dataKey="withSocial" name="با شبکهٔ اجتماعی" stackId="s" fill="var(--cat-break)" radius={[4, 4, 0, 0]} isAnimationActive={animate} />
        <Line yAxisId="rate" dataKey="rate" name="نرخ بدون شبکهٔ اجتماعی" stroke="var(--primary)" strokeWidth={2} dot={{ r: 2.5 }} connectNulls isAnimationActive={animate} />
      </ComposedChart>
    </ChartFrame>
  );
}
