import { ArrowDownLeft, ArrowUpRight, Flame, Timer, Coffee, Moon, Gamepad2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { AnimatedNumber } from "@/components/animated-number";
import { CoinIcon } from "@/components/coin-icon";
import { PageHeader } from "@/components/page-header";
import { getDb } from "@/lib/db";
import { formatCoins } from "@/lib/format";
import { dayKeyOf, formatJalali, formatJalaliDay } from "@/lib/time";
import { getBalance, getDayTotals } from "@/server/ledger";
import { requireSession } from "@/server/auth/session";
import { LEDGER_REASON_LABELS } from "@/lib/labels";
import { cn } from "@/lib/utils";

export default async function DashboardPage() {
  await requireSession();
  const today = dayKeyOf();
  const [balance, totals, recent] = await Promise.all([
    getBalance(),
    getDayTotals(today),
    getDb().ledgerEntry.findMany({ orderBy: { id: "desc" }, take: 6 }),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader title="داشبورد" description={formatJalaliDay(today)} />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="relative overflow-hidden lg:col-span-2">
          <div className="coin-glow pointer-events-none absolute inset-x-0 -top-24 mx-auto h-72 w-72 opacity-70" />
          <CardContent className="relative flex flex-col items-center gap-2 py-10 text-center">
            <CoinIcon className="size-14 drop-shadow-[0_6px_20px_rgba(245,184,61,0.35)]" />
            <p className="text-sm text-muted-foreground">موجودی سکه</p>
            <p className={cn("tabular text-6xl font-black tracking-tight md:text-7xl", balance < 0 ? "text-destructive" : "text-coin")}>
              <AnimatedNumber value={balance} />
            </p>
            {balance < 0 ? <Badge variant="destructive">بدهی سکه</Badge> : null}
          </CardContent>
        </Card>

        <div className="grid grid-cols-2 gap-4 lg:grid-cols-1">
          <StatCard icon={<ArrowUpRight className="size-5" />} label="کسب‌شده امروز" value={totals.earned} tone="text-cat-work" />
          <StatCard icon={<ArrowDownLeft className="size-5" />} label="خرج‌شده امروز" value={totals.spent} tone="text-cat-waste" />
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Flame className="size-4 text-primary" /> اقدام سریع
            </CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-3">
            {[
              { icon: Timer, label: "شروع تمرکز" },
              { icon: Coffee, label: "ثبت اتلاف" },
              { icon: Moon, label: "خوابیدم" },
              { icon: Gamepad2, label: "تفریح" },
            ].map((a) => (
              <Button key={a.label} variant="secondary" className="h-16 flex-col gap-1" disabled>
                <a.icon className="size-5" />
                <span className="text-xs">{a.label}</span>
              </Button>
            ))}
            <p className="col-span-2 text-xs text-muted-foreground">تایمرها در مرحلهٔ ۲ فعال می‌شوند.</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">آخرین تراکنش‌های سکه</CardTitle>
          </CardHeader>
          <CardContent>
            {recent.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">هنوز تراکنشی ثبت نشده است.</p>
            ) : (
              <ul className="divide-y divide-border">
                {recent.map((r) => {
                  const delta = Number(r.delta);
                  return (
                    <li key={r.id.toString()} className="flex items-center justify-between py-2.5 text-sm">
                      <div>
                        <p className="font-medium">{LEDGER_REASON_LABELS[r.reason]}</p>
                        <p className="text-xs text-muted-foreground">{formatJalali(r.createdAt, "d MMMM، HH:mm")}</p>
                      </div>
                      <span className={cn("tabular font-bold", delta >= 0 ? "text-cat-work" : "text-cat-waste")} dir="ltr">
                        {delta >= 0 ? "+" : "−"}
                        {formatCoins(Math.abs(delta))}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function StatCard({ icon, label, value, tone }: { icon: React.ReactNode; label: string; value: number; tone: string }) {
  return (
    <Card>
      <CardContent className="flex h-full flex-col justify-center gap-2 py-5">
        <div className={cn("flex items-center gap-2 text-sm text-muted-foreground")}>
          <span className={tone}>{icon}</span>
          {label}
        </div>
        <p className={cn("tabular text-3xl font-extrabold", tone)}>
          <AnimatedNumber value={value} />
        </p>
      </CardContent>
    </Card>
  );
}
