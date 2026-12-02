import Link from "next/link";
import type { Metadata } from "next";
import { BarChart3, BedDouble, ChevronLeft, ChevronRight, Coins, ListTodo, Target } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { CoinsChart, DailyHoursChart, SessionsChart, SleepChart } from "@/components/stats/charts";
import { YearHeatmap } from "@/components/stats/heatmap";
import { SummaryCards } from "@/components/stats/summary-cards";
import { formatJalaliInput } from "@/lib/jalali";
import { formatDuration, formatNumber, toFaDigits } from "@/lib/format";
import { TASK_STATUS_LABELS } from "@/lib/labels";
import { jalaliYearOf, resolveStatsRange, STAT_CATEGORIES, type RangeKind, type StatsRange } from "@/lib/rules/stats";
import { dayKeyOf, formatJalaliDay, type DayKey } from "@/lib/time";
import { cn } from "@/lib/utils";
import { requireSession } from "@/server/auth/session";
import { requestTime } from "@/server/day";
import { getRangeStats, getWeekSummary, getYearHeatmap } from "@/server/stats";

export const metadata: Metadata = { title: "آمار" };

type Params = { range?: string; offset?: string; from?: string; to?: string; year?: string };

function href(p: Params) {
  const q = new URLSearchParams(Object.entries(p).filter(([, v]) => v !== undefined && v !== "") as [string, string][]);
  const s = q.toString();
  return s ? `/stats?${s}` : "/stats";
}

function rangeParams(r: StatsRange): Params {
  if (r.kind === "custom") return { range: "custom", from: formatJalaliInput(r.from), to: formatJalaliInput(r.to) };
  return { range: r.kind === "week" ? undefined : r.kind, offset: r.offset === 0 ? undefined : String(r.offset) };
}

function rangeTitle(r: StatsRange) {
  if (r.kind === "week") {
    if (r.offset === 0) return "این هفته";
    if (r.offset === -1) return "هفتهٔ قبل";
  }
  if (r.kind === "month") {
    const name = formatJalaliDay(r.from, "MMMM yyyy");
    return r.offset === 0 ? `این ماه (${name})` : name;
  }
  return `${formatJalaliDay(r.from, "d MMMM yyyy")} تا ${formatJalaliDay(r.to, "d MMMM yyyy")}`;
}

const label = (d: DayKey, kind: RangeKind) => formatJalaliDay(d, kind === "week" ? "EEEE" : "d MMM");

export default async function StatsPage({ searchParams }: PageProps<"/stats">) {
  await requireSession();
  const sp = (await searchParams) as Params;
  const now = requestTime();
  const today = dayKeyOf(now);
  const range = resolveStatsRange({ kind: sp.range, offset: sp.offset, from: sp.from, to: sp.to, today });
  const currentYear = jalaliYearOf(today);
  const parsedYear = Number.parseInt(sp.year ?? "", 10);
  const year = Number.isFinite(parsedYear) && parsedYear >= 1300 && parsedYear <= currentYear ? parsedYear : currentYear;

  const [data, summary, heatmap] = await Promise.all([getRangeStats(range, now), getWeekSummary(now), getYearHeatmap(year, now)]);

  const hoursData = data.hours.map((h) => ({
    label: label(h.day, range.kind),
    fullLabel: formatJalaliDay(h.day),
    ...(Object.fromEntries(STAT_CATEGORIES.map((c) => [c, Math.round((h.minutes[c] / 60) * 100) / 100])) as Record<
      (typeof STAT_CATEGORIES)[number],
      number
    >),
  }));
  const totals = Object.fromEntries(STAT_CATEGORIES.map((c) => [c, data.hours.reduce((s, h) => s + h.minutes[c], 0)])) as Record<
    (typeof STAT_CATEGORIES)[number],
    number
  >;
  const hasTime = STAT_CATEGORIES.some((c) => c !== "UNLOGGED" && totals[c] > 0);

  const coinData = data.coins.map((c) => ({ ...c, label: label(c.day, range.kind), fullLabel: formatJalaliDay(c.day) }));
  const earned = data.coins.reduce((s, c) => s + c.earned, 0);
  const spent = data.coins.reduce((s, c) => s + c.spent, 0);

  const sessionData = data.sessions.map((s) => ({
    ...s,
    label: label(s.day, range.kind),
    fullLabel: formatJalaliDay(s.day),
    rate: s.sessions > 0 ? Math.round((s.noSocialMedia / s.sessions) * 100) : null,
  }));
  const sessionTotal = data.sessions.reduce((s, d) => s + d.sessions, 0);
  const nsmTotal = data.sessions.reduce((s, d) => s + d.noSocialMedia, 0);

  const sleepData = data.sleep.map((s) => ({ ...s, label: label(s.day, range.kind), fullLabel: formatJalaliDay(s.day) }));
  const nights = data.sleep.filter((s) => s.bed !== null);

  const kinds: { kind: RangeKind; title: string }[] = [
    { kind: "week", title: "هفته" },
    { kind: "month", title: "ماه" },
    { kind: "custom", title: "بازهٔ دلخواه" },
  ];

  return (
    <div className="space-y-6">
      <PageHeader title="آمار" description="هفتهٔ جاری تا امروز در مقایسه با همین روزهای هفتهٔ قبل" />

      <SummaryCards thisWeek={summary.thisWeek} lastWeek={summary.lastWeek} />

      <Card>
        <CardContent className="flex flex-col gap-4 py-4 lg:flex-row lg:items-center lg:justify-between">
          <nav aria-label="بازهٔ زمانی" className="inline-flex w-fit rounded-xl bg-muted p-1">
            {kinds.map((k) => {
              const active = range.kind === k.kind;
              return (
                <Link
                  key={k.kind}
                  href={href({ range: k.kind === "week" ? undefined : k.kind, year: sp.year })}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "rounded-lg px-4 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {k.title}
                </Link>
              );
            })}
          </nav>

          {range.kind === "custom" ? (
            <form method="get" action="/stats" className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="range" value="custom" />
              {sp.year ? <input type="hidden" name="year" value={sp.year} /> : null}
              <div className="space-y-1">
                <Label htmlFor="stats-from" className="text-xs">
                  از
                </Label>
                <Input id="stats-from" name="from" dir="ltr" inputMode="numeric" defaultValue={formatJalaliInput(range.from)} className="h-9 w-32 text-center" placeholder="۱۴۰۴/۰۱/۰۱" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="stats-to" className="text-xs">
                  تا
                </Label>
                <Input id="stats-to" name="to" dir="ltr" inputMode="numeric" defaultValue={formatJalaliInput(range.to)} className="h-9 w-32 text-center" placeholder="۱۴۰۴/۰۱/۳۰" />
              </div>
              <Button type="submit" size="sm" className="h-9">
                نمایش
              </Button>
            </form>
          ) : (
            <div className="flex items-center gap-2">
              <Button asChild variant="outline" size="icon" aria-label={range.kind === "week" ? "هفتهٔ قبل" : "ماه قبل"}>
                <Link href={href({ ...rangeParams({ ...range, offset: range.offset - 1 }), year: sp.year })}>
                  <ChevronRight className="size-4" />
                </Link>
              </Button>
              <p className="min-w-40 text-center text-sm font-bold">{rangeTitle(range)}</p>
              {range.offset < 0 ? (
                <Button asChild variant="outline" size="icon" aria-label={range.kind === "week" ? "هفتهٔ بعد" : "ماه بعد"}>
                  <Link href={href({ ...rangeParams({ ...range, offset: range.offset + 1 }), year: sp.year })}>
                    <ChevronLeft className="size-4" />
                  </Link>
                </Button>
              ) : (
                <Button variant="outline" size="icon" disabled aria-label="دورهٔ بعد هنوز نرسیده">
                  <ChevronLeft className="size-4" />
                </Button>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <BarChart3 className="size-4 text-primary" aria-hidden="true" /> ساعت‌های هر روز
          </CardTitle>
          <CardDescription>
            {range.kind === "custom" ? rangeTitle(range) : null}
            {range.kind === "custom" ? " · " : null}
            کار {formatDuration(totals.WORK)} · اتلاف {formatDuration(totals.WASTE)} · ثبت‌نشده {formatDuration(totals.UNLOGGED)}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {hasTime ? (
            <DailyHoursChart data={hoursData} />
          ) : (
            <EmptyState icon={BarChart3} title="در این بازه چیزی ثبت نشده است" description="با شروع یک جلسهٔ تمرکز یا ثبت خواب، نمودار پر می‌شود." />
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Coins className="size-4 text-coin" aria-hidden="true" /> سکه‌ها
            </CardTitle>
            <CardDescription>
              کسب‌شده {formatNumber(earned, 2)} · خرج‌شده {formatNumber(spent, 2)}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {earned > 0 || spent > 0 ? (
              <CoinsChart data={coinData} />
            ) : (
              <EmptyState icon={Coins} title="در این بازه سکه‌ای جابه‌جا نشده است" />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Target className="size-4 text-cat-break" aria-hidden="true" /> جلسه‌های تمرکز
            </CardTitle>
            <CardDescription>
              {formatNumber(sessionTotal)} جلسه
              {sessionTotal > 0 ? ` · ${formatNumber(Math.round((nsmTotal / sessionTotal) * 100))}٪ بدون شبکهٔ اجتماعی` : ""}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {sessionTotal > 0 ? (
              <SessionsChart data={sessionData} />
            ) : (
              <EmptyState icon={Target} title="در این بازه جلسهٔ کاملی نیست" description="فقط جلسه‌هایی که به حداقل طول رسیده‌اند شمرده می‌شوند." />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <BedDouble className="size-4 text-cat-sleep" aria-hidden="true" /> خواب و بیداری
            </CardTitle>
            <CardDescription>
              {nights.length > 0
                ? `${formatNumber(nights.length)} شب · خط‌چین: ساعت هدف`
                : "ساعت خوابیدن و بیدار شدن در مقایسه با هدف"}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {nights.length > 0 ? (
              <SleepChart data={sleepData} />
            ) : (
              <EmptyState icon={BedDouble} title="در این بازه خوابی ثبت نشده است" description="دکمه‌های «خوابیدم» و «بیدار شدم» را بزنید." />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ListTodo className="size-4 text-primary" aria-hidden="true" /> کارهای برتر
            </CardTitle>
            <CardDescription>بر اساس زمان کار متصل در این بازه</CardDescription>
          </CardHeader>
          <CardContent>
            {data.topTasks.length === 0 ? (
              <EmptyState icon={ListTodo} title="هیچ جلسه‌ای به کاری متصل نبوده است" description="هنگام شروع جلسه یک کار انتخاب کنید." />
            ) : (
              <ol className="space-y-3">
                {data.topTasks.map((t, i) => {
                  const max = data.topTasks[0].minutes;
                  return (
                    <li key={t.id} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-3 text-sm">
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="tabular w-5 shrink-0 text-muted-foreground">{toFaDigits(i + 1)}</span>
                          <span className="truncate font-medium">{t.title}</span>
                          {t.status === "DONE" || t.status === "CANCELLED" ? (
                            <Badge variant="secondary" className="shrink-0">
                              {TASK_STATUS_LABELS[t.status]}
                            </Badge>
                          ) : null}
                        </span>
                        <span className="tabular shrink-0 text-xs text-muted-foreground">{formatDuration(t.minutes)}</span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                        <div className="h-full rounded-full bg-cat-work transition-[width] duration-500" style={{ width: `${(t.minutes / max) * 100}%` }} />
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <div className="space-y-1.5">
            <CardTitle className="text-base">نقشهٔ کار سال {toFaDigits(year)}</CardTitle>
            <CardDescription>هر خانه یک روز؛ هفته‌ها از شنبه شروع می‌شوند.</CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Button asChild variant="outline" size="icon" aria-label="سال قبل">
              <Link href={href({ ...rangeParams(range), year: String(year - 1) })}>
                <ChevronRight className="size-4" />
              </Link>
            </Button>
            {year < currentYear ? (
              <Button asChild variant="outline" size="icon" aria-label="سال بعد">
                <Link href={href({ ...rangeParams(range), year: year + 1 === currentYear ? undefined : String(year + 1) })}>
                  <ChevronLeft className="size-4" />
                </Link>
              </Button>
            ) : (
              <Button variant="outline" size="icon" disabled aria-label="سال بعد هنوز نرسیده">
                <ChevronLeft className="size-4" />
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent>
          <YearHeatmap heatmap={heatmap} today={today} />
        </CardContent>
      </Card>
    </div>
  );
}
