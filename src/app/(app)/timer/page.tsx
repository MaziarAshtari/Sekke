import type { Metadata } from "next";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/page-header";
import { TimerPanel } from "@/components/timer/timer-panel";
import { TimelineBar } from "@/components/timer/timeline-bar";
import { formatNumber } from "@/lib/format";
import { dayWindow } from "@/lib/rules/manual";
import { requireSession } from "@/server/auth/session";
import { getBalance } from "@/server/ledger";
import { getActiveTimerDTO, getDayOverview, getOpenTasks, requestTime } from "@/server/day";

export const metadata: Metadata = { title: "تایمر" };

export default async function TimerPage() {
  await requireSession();
  const now = requestTime();
  const [active, overview, tasks, balance] = await Promise.all([
    getActiveTimerDTO(),
    getDayOverview(undefined, now),
    getOpenTasks(),
    getBalance(),
  ]);
  const { settings } = overview;
  // A running session is not yet counted in sessionCount.
  const sessionNumber = overview.sessionCount + 1;

  return (
    <div className="space-y-6">
      <PageHeader
        title="تایمر"
        description={`جلسهٔ ${formatNumber(sessionNumber)} امروز · از جلسهٔ ${formatNumber(settings.multiplierFromSession)} به بعد سکه ×${formatNumber(settings.sessionMultiplier, 2)}`}
      />
      <Card className="overflow-hidden">
        <CardContent className="py-10">
          <TimerPanel
            active={active}
            serverNow={now}
            sessionNumber={sessionNumber}
            tasks={tasks}
            balance={balance}
            leisureMinutesPerCoin={settings.leisureMinutesPerCoin}
            settings={{
              focusMinutes: settings.focusMinutes,
              fullSessionCoins: settings.fullSessionCoins,
              perMinuteCoins: settings.perMinuteCoins,
              minSessionMinutes: settings.minSessionMinutes,
              noSocialMediaBonus: settings.noSocialMediaBonus,
              multiplierFromSession: settings.multiplierFromSession,
              sessionMultiplier: settings.sessionMultiplier,
              breakFreeMinutes: settings.breakFreeMinutes,
              breakMaxMinutes: settings.breakMaxMinutes,
            }}
          />
        </CardContent>
      </Card>
      <Card>
        <CardContent className="pt-6">
          <TimelineBar segments={overview.segments} window={dayWindow(overview.day)} totals={overview.totals} />
        </CardContent>
      </Card>
    </div>
  );
}
