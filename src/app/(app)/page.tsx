import Link from "next/link";
import { ArrowDownLeft, ArrowUpRight, Coins, Flame, ListChecks, ListTodo, Target } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AnimatedNumber } from "@/components/animated-number";
import { CoinIcon } from "@/components/coin-icon";
import { PageHeader } from "@/components/page-header";
import { ActiveTimerCard } from "@/components/timer/active-timer-card";
import { QuickActions } from "@/components/timer/quick-actions";
import { TimelineBar } from "@/components/timer/timeline-bar";
import { DayEntries } from "@/components/timer/day-entries";
import { formatCoins, formatNumber } from "@/lib/format";
import { LiveBalance } from "@/components/leisure/leisure";
import { TaskProgress } from "@/components/tasks/task-card";
import { topOpenTasks } from "@/server/tasks";
import { dayKeyOf, formatJalaliDay } from "@/lib/time";
import { dayWindow } from "@/lib/rules/manual";
import { getBalance, listDayLedgerGroups } from "@/server/ledger";
import { LedgerGroupList } from "@/components/ledger-groups";
import { getActiveTimerDTO, getDayOverview, requestTime } from "@/server/day";
import { requireSession } from "@/server/auth/session";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/empty-state";

export default async function DashboardPage() {
  await requireSession();
  const now = requestTime();
  const [balance, overview, active, topTasks, todayLedger] = await Promise.all([
    getBalance(),
    getDayOverview(undefined, now),
    getActiveTimerDTO(),
    topOpenTasks(5, now),
    listDayLedgerGroups(dayKeyOf(now), now),
  ]);
  const { settings, coins } = overview;

  return (
    <div className="space-y-6">
      <PageHeader title="داشبورد" description={formatJalaliDay(overview.day)} />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="relative overflow-hidden lg:col-span-2">
          <div className="coin-glow pointer-events-none absolute inset-x-0 -top-24 mx-auto h-72 w-72 opacity-70" />
          <CardContent className="relative flex flex-col items-center gap-2 py-8 text-center">
            <CoinIcon className="size-14 drop-shadow-[0_6px_20px_rgba(245,184,61,0.35)]" />
            <p className="text-sm text-muted-foreground">موجودی سکه</p>
            <LiveBalance active={active} balance={balance} serverNow={now} />
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex h-full flex-col justify-center py-5">
            <ActiveTimerCard active={active} serverNow={now} breakMaxMinutes={settings.breakMaxMinutes} />
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat icon={<ArrowUpRight className="size-5" />} label="کسب‌شده امروز" tone="text-cat-work">
          <AnimatedNumber value={coins.earned} />
        </Stat>
        <Stat icon={<ArrowDownLeft className="size-5" />} label="خرج‌شده امروز" tone="text-cat-waste">
          <AnimatedNumber value={coins.spent} />
        </Stat>
        <Stat icon={<Flame className="size-5" />} label="روزهای پیاپی" tone="text-coin">
          {formatNumber(overview.streak)}
          <span className="ms-1 text-sm font-medium text-muted-foreground">روز</span>
        </Stat>
        <Stat icon={<Target className="size-5" />} label="جلسه‌های امروز" tone="text-cat-break">
          {formatNumber(overview.sessionCount)}
          {overview.sessionCount > 0 ? (
            <span className="ms-1 text-xs font-medium text-muted-foreground">
              ({formatNumber(overview.noSocialMediaCount)} بدون شبکهٔ اجتماعی)
            </span>
          ) : null}
        </Stat>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">خط زمانی امروز</CardTitle>
        </CardHeader>
        <CardContent>
          <TimelineBar segments={overview.segments} window={dayWindow(overview.day)} totals={overview.totals} />
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">اقدام سریع</CardTitle>
          </CardHeader>
          <CardContent>
            <QuickActions
              active={active}
              manualWindowMinutes={settings.manualWindowMinutes}
              manualRemainingMinutes={Math.max(0, settings.manualMaxMinutesPerDay - overview.manualMinutesUsed)}
              balance={balance}
              leisureMinutesPerCoin={settings.leisureMinutesPerCoin}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ListChecks className="size-4 text-primary" /> ثبت‌های امروز
            </CardTitle>
          </CardHeader>
          <CardContent>
            <DayEntries entries={overview.entries} now={now} locked={false} />
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="flex items-center gap-2 text-base">
            <ListTodo className="size-4 text-primary" /> کارهای باز
          </CardTitle>
          <Link href="/tasks" className="text-xs text-muted-foreground hover:text-foreground">
            همهٔ کارها
          </Link>
        </CardHeader>
        <CardContent>
          {topTasks.length === 0 ? (
            <EmptyState icon={ListTodo} title="کار بازی ندارید." className="py-6">
              <Link href="/tasks" className="text-sm text-primary underline-offset-4 hover:underline">
                یک کار بسازید
              </Link>
            </EmptyState>
          ) : (
            <ul className="divide-y divide-border">
              {topTasks.map((t) => (
                <li key={t.id} className="grid gap-2 py-3 sm:grid-cols-[1fr_12rem] sm:items-center sm:gap-6">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{t.title}</p>
                    <p className="text-xs text-muted-foreground">
                      پاداش <span className="font-bold text-coin">{formatCoins(t.rewardCoins)}</span> سکه
                      {t.check.eligible ? " · آمادهٔ دریافت پاداش" : ""}
                    </p>
                  </div>
                  <TaskProgress task={t} compact />
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="flex items-center gap-2 text-base">
            <Coins className="size-4 text-coin" /> سکه‌های امروز
          </CardTitle>
          <Link href="/history?tab=ledger" className="text-xs text-muted-foreground hover:text-foreground">
            دفتر سکه
          </Link>
        </CardHeader>
        <CardContent className="px-0">
          {todayLedger.length === 0 ? (
            <EmptyState icon={Coins} title="امروز هنوز سکه‌ای جابه‌جا نشده است." className="py-6" />
          ) : (
            <LedgerGroupList groups={todayLedger.slice(0, 8)} showDay={false} />
          )}
        </CardContent>
      </Card>
      </div>
    </div>
  );
}

function Stat({ icon, label, tone, children }: { icon: React.ReactNode; label: string; tone: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardContent className="flex h-full flex-col justify-center gap-2 py-5">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <span className={tone}>{icon}</span>
          {label}
        </div>
        <p className={cn("tabular text-3xl font-extrabold", tone)}>{children}</p>
      </CardContent>
    </Card>
  );
}
