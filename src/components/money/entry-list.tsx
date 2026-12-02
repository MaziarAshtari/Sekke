"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Landmark, Loader2, Lock, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatCoins, formatMoney } from "@/lib/format";
import { ESSENTIAL_CATEGORY_LABELS, MONEY_KIND_LABELS } from "@/lib/labels";
import { formatJalaliDay } from "@/lib/time";
import { deleteMoneyEntryAction } from "@/app/(app)/money/actions";
import type { MoneyEntryView } from "@/server/money";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/empty-state";

const KIND_TONE = {
  INCOME: "text-cat-work",
  ESSENTIAL: "text-foreground",
  FUN: "text-cat-leisure",
  INVESTMENT: "text-cat-break",
} as const;

export function MoneyEntryList({ entries, currency }: { entries: MoneyEntryView[]; currency: string }) {
  const [target, setTarget] = useState<MoneyEntryView | null>(null);
  const [pending, startTransition] = useTransition();

  function remove() {
    if (!target) return;
    startTransition(async () => {
      const res = await deleteMoneyEntryAction(target.type, target.id);
      setTarget(null);
      if (!res.ok) toast.error(res.error);
      else toast.info(target.kind === "FUN" ? "حذف شد و سکه‌ها برگشت." : "حذف شد.");
    });
  }

  if (entries.length === 0) return <EmptyState icon={Landmark} title="هنوز چیزی ثبت نشده است." className="py-6" />;

  return (
    <>
      <ul className="divide-y divide-border">
        {entries.map((e) => (
          <li key={`${e.type}-${e.id}`} className="flex items-start justify-between gap-3 px-6 py-3">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="secondary" className={KIND_TONE[e.kind]}>
                  {MONEY_KIND_LABELS[e.kind]}
                </Badge>
                {e.essentialCategory ? <Badge variant="outline">{ESSENTIAL_CATEGORY_LABELS[e.essentialCategory]}</Badge> : null}
                {e.origin === "RECONCILIATION" ? (
                  <Badge variant="outline" className="gap-1">
                    <Landmark className="size-3" /> از صورت‌حساب
                  </Badge>
                ) : null}
                <span className="truncate text-sm font-medium">{e.title}</span>
              </div>
              <p className="text-xs text-muted-foreground">
                {formatJalaliDay(e.date, "EEEE d MMMM yyyy")}
                {e.kind === "INCOME" && e.investment !== null && e.spending !== null
                  ? ` · سرمایه‌گذاری ${formatMoney(e.investment, currency)} · حساب خرج ${formatMoney(e.spending, currency)}`
                  : null}
                {e.kind === "FUN" && e.coinCost !== null
                  ? ` · ${formatCoins(e.coinCost)} سکه${e.baseline ? ` (پایه ${formatMoney(e.baseline, currency)})` : ""} · مرجع ${formatMoney(e.referenceAmount ?? 0, currency)}`
                  : null}
                {e.note ? ` · ${e.note}` : null}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <span className={cn("tabular text-sm font-bold", e.kind === "INCOME" ? "text-cat-work" : undefined)}>
                {e.kind === "INCOME" ? "+" : "−"}
                {formatMoney(e.amount, currency)}
              </span>
              {e.locked ? (
                <span className="flex size-8 items-center justify-center text-muted-foreground/60" title="روز قفل است؛ حذف ممکن نیست.">
                  <Lock className="size-3.5" />
                </span>
              ) : !e.linked ? (
                <Button size="icon" variant="ghost" className="size-8 text-muted-foreground" onClick={() => setTarget(e)} aria-label="حذف">
                  <Trash2 className="size-4" />
                </Button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>

      <Dialog open={target !== null} onOpenChange={(o) => (o ? null : setTarget(null))}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>حذف این ثبت؟</DialogTitle>
            <DialogDescription>
              {target?.kind === "FUN" ? "سکه‌های این خرید با یک ردیف اصلاحیه برمی‌گردد. " : ""}
              حذف در تاریخچه ثبت می‌شود.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="destructive" onClick={remove} disabled={pending}>
              {pending ? <Loader2 className="size-4 animate-spin" /> : null} حذف
            </Button>
            <Button variant="secondary" onClick={() => setTarget(null)}>
              بازگشت
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
