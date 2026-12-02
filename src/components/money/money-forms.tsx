"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { AlertTriangle, Loader2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CoinAmount } from "@/components/leisure/leisure";
import { AmountField, JalaliDateField, useJalaliToday } from "@/components/money/fields";
import { formatCoins, formatMoney, formatNumber } from "@/lib/format";
import { ESSENTIAL_CATEGORY_LABELS } from "@/lib/labels";
import { funCoinCost, parseAmount, splitIncome } from "@/lib/rules/money";
import { ESSENTIAL_CATEGORIES, type EssentialCategoryKey } from "@/lib/rules/reconcile";
import type { DayKey } from "@/lib/time";
import {
  createEssentialAction,
  createFunPurchaseAction,
  createIncomeAction,
  recordInvestmentAction,
} from "@/app/(app)/money/actions";

export type MoneyFormsProps = {
  today: DayKey;
  currency: string;
  investmentRatio: number;
  referenceAmount: number;
  coinsPerPercent: number;
  coinBalance: number;
  pendingInvestment: number;
};

export function MoneyForms(props: MoneyFormsProps) {
  return (
    <Tabs defaultValue="income" dir="rtl">
      <TabsList className="flex-wrap">
        <TabsTrigger value="income">درآمد</TabsTrigger>
        <TabsTrigger value="essential">هزینهٔ ضروری</TabsTrigger>
        <TabsTrigger value="fun">خرید تفریحی</TabsTrigger>
        <TabsTrigger value="invest">ثبت سرمایه‌گذاری</TabsTrigger>
      </TabsList>
      <TabsContent value="income" className="pt-4">
        <IncomeForm {...props} />
      </TabsContent>
      <TabsContent value="essential" className="pt-4">
        <EssentialForm {...props} />
      </TabsContent>
      <TabsContent value="fun" className="pt-4">
        <FunForm {...props} />
      </TabsContent>
      <TabsContent value="invest" className="pt-4">
        <InvestForm {...props} />
      </TabsContent>
    </Tabs>
  );
}

function IncomeForm({ today, currency, investmentRatio }: MoneyFormsProps) {
  const [amount, setAmount] = useState("");
  const [source, setSource] = useState("");
  const [note, setNote] = useState("");
  const [date, setDate] = useJalaliToday(today);
  const [pending, startTransition] = useTransition();
  const parsed = parseAmount(amount);
  const split = parsed && parsed > 0 ? splitIncome(parsed, investmentRatio) : null;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await createIncomeAction({ amount, source, date, note });
      if (!res.ok) return void toast.error(res.error);
      toast.success("درآمد ثبت شد.");
      setAmount("");
      setSource("");
      setNote("");
    });
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <AmountField id="inc-amount" label="مبلغ" value={amount} onChange={setAmount} currency={currency} />
        <div className="space-y-2">
          <Label htmlFor="inc-source">منبع</Label>
          <Input id="inc-source" value={source} onChange={(e) => setSource(e.target.value)} maxLength={120} required placeholder="مثلاً: حقوق" />
        </div>
        <JalaliDateField id="inc-date" value={date} onChange={setDate} today={today} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="inc-note">
          یادداشت <span className="text-xs text-muted-foreground">(اختیاری)</span>
        </Label>
        <Input id="inc-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          {split ? (
            <>
              سرمایه‌گذاری ({formatNumber(investmentRatio * 100)}٪): <b className="text-foreground">{formatMoney(split.investment, currency)}</b> · حساب خرج:{" "}
              <b className="text-foreground">{formatMoney(split.spending, currency)}</b>
            </>
          ) : (
            `${formatNumber(investmentRatio * 100)}٪ هر درآمد به سرمایه‌گذاری می‌رود (فقط ثبت، غیرقابل خرج).`
          )}
        </p>
        <Button type="submit" disabled={pending}>
          {pending ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />} ثبت درآمد
        </Button>
      </div>
    </form>
  );
}

function EssentialForm({ today, currency }: MoneyFormsProps) {
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState<EssentialCategoryKey>("FOOD");
  const [description, setDescription] = useState("");
  const [date, setDate] = useJalaliToday(today);
  const [pending, startTransition] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await createEssentialAction({ amount, category, date, description });
      if (!res.ok) return void toast.error(res.error);
      toast.success("هزینهٔ ضروری ثبت شد.", { description: "بدون سکه، از حساب خرج کم شد." });
      setAmount("");
      setDescription("");
    });
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <AmountField id="ess-amount" label="مبلغ" value={amount} onChange={setAmount} currency={currency} />
        <div className="space-y-2">
          <Label>دسته</Label>
          <Select value={category} onValueChange={(v) => setCategory(v as EssentialCategoryKey)} dir="rtl">
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ESSENTIAL_CATEGORIES.map((c) => (
                <SelectItem key={c} value={c}>
                  {ESSENTIAL_CATEGORY_LABELS[c]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <JalaliDateField id="ess-date" value={date} onChange={setDate} today={today} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="ess-desc">
          توضیح <span className="text-xs text-muted-foreground">(اختیاری)</span>
        </Label>
        <Input id="ess-desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} />
      </div>
      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          {pending ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />} ثبت هزینه
        </Button>
      </div>
    </form>
  );
}

function FunForm({ today, currency, referenceAmount, coinsPerPercent, coinBalance }: MoneyFormsProps) {
  const [amount, setAmount] = useState("");
  const [baseline, setBaseline] = useState("");
  const [description, setDescription] = useState("");
  const [date, setDate] = useJalaliToday(today);
  const [confirm, setConfirm] = useState<{ coins: number; balance: number } | null>(null);
  const [pending, startTransition] = useTransition();

  const a = parseAmount(amount);
  const b = baseline.trim() ? parseAmount(baseline) : 0;
  const baselineTooHigh = a !== null && b !== null && b > a;
  const coins = a && a > 0 && b !== null && !baselineTooHigh ? funCoinCost({ amount: a, baseline: b, referenceAmount, coinsPerPercent }) : null;
  const noReference = !(referenceAmount > 0);

  function openConfirm(e: React.FormEvent) {
    e.preventDefault();
    if (coins === null) return;
    setConfirm({ coins, balance: coinBalance });
  }

  function submit(allowDebt: boolean) {
    if (!confirm) return;
    startTransition(async () => {
      const res = await createFunPurchaseAction({ amount, baseline, description, date, expectedCoins: confirm.coins, allowDebt });
      if (!res.ok) return void toast.error(res.error);
      const d = res.data;
      if (d.status === "quote_changed") {
        toast.info("مبلغ مرجع تغییر کرد؛ هزینهٔ جدید را بررسی کنید.");
        return setConfirm({ coins: d.coins, balance: confirm.balance });
      }
      if (d.status === "needs_debt_confirmation") return setConfirm({ coins: d.coins, balance: d.balance });
      setConfirm(null);
      toast.success(`خرید تفریحی ثبت شد: −${formatCoins(d.coins)} سکه`, {
        description: d.balanceAfter < 0 ? `بدهی سکه: ${formatCoins(-d.balanceAfter)}` : undefined,
      });
      setAmount("");
      setBaseline("");
      setDescription("");
    });
  }

  const after = confirm ? confirm.balance - confirm.coins : 0;
  const debt = confirm !== null && after < 0;

  return (
    <form onSubmit={openConfirm} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <AmountField id="fun-amount" label="مبلغ خرید" value={amount} onChange={setAmount} currency={currency} />
        <AmountField id="fun-baseline" label="مبلغ پایه" value={baseline} onChange={setBaseline} currency={currency} optional />
        <JalaliDateField id="fun-date" value={date} onChange={setDate} today={today} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="fun-desc">شرح</Label>
        <Input id="fun-desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} required placeholder="مثلاً: شام بیرون" />
        <p className="text-xs text-muted-foreground">مبلغ پایه بخشی است که در هر حال خرج می‌شد (مثلاً قیمت یک وعدهٔ معمولی)؛ فقط مازاد آن سکه می‌خواهد.</p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm">
          {noReference ? (
            <span className="text-destructive">هنوز مبلغ مرجعی نیست؛ ابتدا درآمدی ثبت کنید.</span>
          ) : baselineTooHigh ? (
            <span className="text-destructive">مبلغ پایه نمی‌تواند از مبلغ خرید بیشتر باشد.</span>
          ) : coins !== null ? (
            <>
              هزینه: <b className="tabular text-coin">{formatCoins(coins)}</b> سکه
            </>
          ) : (
            <span className="text-muted-foreground">هزینهٔ سکه پیش از تأیید نشان داده می‌شود.</span>
          )}
        </p>
        <Button type="submit" disabled={pending || coins === null}>
          <Plus className="size-4" /> ثبت خرید تفریحی
        </Button>
      </div>

      <Dialog open={confirm !== null} onOpenChange={(o) => (o ? null : setConfirm(null))}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{debt ? "سکهٔ کافی ندارید" : "تأیید خرید تفریحی"}</DialogTitle>
            <DialogDescription>
              {description || "خرید تفریحی"} · {a !== null ? formatMoney(a, currency) : ""}
            </DialogDescription>
          </DialogHeader>
          {confirm ? (
            <div className="space-y-2 rounded-xl bg-muted p-3 text-sm">
              <Row label="هزینه">
                <b className="text-coin">{formatCoins(confirm.coins)} سکه</b>
              </Row>
              <Row label="موجودی فعلی">
                <CoinAmount value={confirm.balance} />
              </Row>
              <Row label="پس از خرید">
                <CoinAmount value={after} />
              </Row>
            </div>
          ) : null}
          {debt ? (
            <p className="flex items-start gap-2 text-sm text-destructive">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" /> با ثبت این خرید {formatCoins(-after)} سکه بدهکار می‌شوید.
            </p>
          ) : null}
          <DialogFooter className="gap-2">
            <Button variant={debt ? "destructive" : "default"} onClick={() => submit(debt)} disabled={pending}>
              {pending ? <Loader2 className="size-4 animate-spin" /> : null} {debt ? "ثبت با بدهی سکه" : "تأیید و ثبت"}
            </Button>
            <Button variant="secondary" onClick={() => setConfirm(null)}>
              منصرف شدم
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </form>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}

function InvestForm({ today, currency, pendingInvestment }: MoneyFormsProps) {
  const [amount, setAmount] = useState(pendingInvestment > 0 ? String(pendingInvestment) : "");
  const [description, setDescription] = useState("");
  const [date, setDate] = useJalaliToday(today);
  const [pending, startTransition] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await recordInvestmentAction({ amount, date, description });
      if (!res.ok) return void toast.error(res.error);
      toast.success("سرمایه‌گذاری ثبت شد.");
      setAmount("");
      setDescription("");
    });
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <p className="text-sm text-muted-foreground">
        وقتی پول سهم سرمایه‌گذاری را واقعاً منتقل کردید (مثلاً کریپتو خریدید) اینجا ثبت کنید. در انتظار سرمایه‌گذاری:{" "}
        <b className="text-foreground">{formatMoney(Math.max(0, pendingInvestment), currency)}</b>
      </p>
      <div className="grid gap-4 sm:grid-cols-3">
        <AmountField id="inv-amount" label="مبلغ منتقل‌شده" value={amount} onChange={setAmount} currency={currency} />
        <div className="space-y-2">
          <Label htmlFor="inv-desc">
            شرح <span className="text-xs text-muted-foreground">(اختیاری)</span>
          </Label>
          <Input id="inv-desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} placeholder="مثلاً: خرید بیت‌کوین" />
        </div>
        <JalaliDateField id="inv-date" value={date} onChange={setDate} today={today} />
      </div>
      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          {pending ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />} ثبت سرمایه‌گذاری
        </Button>
      </div>
    </form>
  );
}
