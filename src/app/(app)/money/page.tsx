import Link from "next/link";
import type { Metadata } from "next";
import { Coins, FileSpreadsheet, PiggyBank, Scale, Wallet } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/page-header";
import { MoneyForms } from "@/components/money/money-forms";
import { MoneyEntryList } from "@/components/money/entry-list";
import { formatMoney, formatNumber } from "@/lib/format";
import { dayKeyOf } from "@/lib/time";
import { requireSession } from "@/server/auth/session";
import { requestTime } from "@/server/day";
import { getSettings } from "@/server/settings";
import { getMoneyOverview, listMoneyEntries } from "@/server/money";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "پول" };

const JALALI_MONTHS = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"];

export default async function MoneyPage() {
  await requireSession();
  const today = dayKeyOf(requestTime());
  const [overview, entries, settings] = await Promise.all([getMoneyOverview(today), listMoneyEntries(), getSettings(today)]);
  const cur = settings.currencyLabel;
  const ref = overview.reference;
  const refBasis =
    ref.basis === "none"
      ? "هنوز واریزی به حساب خرج ثبت نشده است."
      : ref.basis === "current"
        ? `هنوز ماه کاملی نیست؛ واریزهای ${JALALI_MONTHS[ref.months[0].month - 1]} تاکنون.`
        : `میانگین ${formatNumber(ref.months.length)} ماه کامل: ${ref.months.map((m) => JALALI_MONTHS[m.month - 1]).join("، ")}`;

  return (
    <div className="space-y-6">
      <PageHeader title="پول" description="درآمد، هزینه‌ها، خرید تفریحی با سکه و سهم سرمایه‌گذاری.">
        <Link href="/reconcile" className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <FileSpreadsheet className="size-4" /> تطبیق با صورت‌حساب بلو
        </Link>
      </PageHeader>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat icon={<Wallet className="size-5" />} label="موجودی حساب خرج" tone={overview.spendingBalance < 0 ? "text-destructive" : "text-cat-work"}>
          {formatMoney(overview.spendingBalance, cur)}
        </Stat>
        <Stat icon={<PiggyBank className="size-5" />} label="در انتظار سرمایه‌گذاری" tone="text-cat-break" sub={`سرمایه‌گذاری‌شده: ${formatMoney(overview.investment.invested, cur)} · کل سهم: ${formatMoney(overview.investment.allocated, cur)}`}>
          {formatMoney(overview.investment.pending, cur)}
        </Stat>
        <Stat icon={<Scale className="size-5" />} label="مبلغ مرجع" tone="text-foreground" sub={refBasis}>
          {formatMoney(ref.amount, cur)}
        </Stat>
        <Stat
          icon={<Coins className="size-5" />}
          label="ارزش هر سکه"
          tone="text-coin"
          sub={`۱٪ مرجع = ${formatMoney(ref.value.percent, cur)} = ${formatNumber(ref.coinsPerPercent, 2)} سکه`}
        >
          {formatMoney(ref.value.coin, cur)}
        </Stat>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">ثبت جدید</CardTitle>
        </CardHeader>
        <CardContent>
          <MoneyForms
            today={today}
            currency={cur}
            investmentRatio={settings.investmentRatio}
            referenceAmount={ref.amount}
            coinsPerPercent={ref.coinsPerPercent}
            coinBalance={overview.coinBalance}
            pendingInvestment={overview.investment.pending}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">ثبت‌های اخیر</CardTitle>
        </CardHeader>
        <CardContent className="px-0">
          <MoneyEntryList entries={entries} currency={cur} />
        </CardContent>
      </Card>
    </div>
  );
}

function Stat({ icon, label, tone, sub, children }: { icon: React.ReactNode; label: string; tone: string; sub?: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardContent className="flex h-full flex-col justify-center gap-2 py-5">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <span className={tone}>{icon}</span>
          {label}
        </div>
        <p className={cn("tabular text-xl font-extrabold whitespace-nowrap", tone)}>{children}</p>
        {sub ? <p className="text-xs text-muted-foreground">{sub}</p> : null}
      </CardContent>
    </Card>
  );
}
