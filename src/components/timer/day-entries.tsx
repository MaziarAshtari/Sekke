"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { Check, Clock, Lock, Trash2 } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { CATEGORY_LABELS } from "@/lib/labels";
import { formatDuration } from "@/lib/format";
import { formatJalali } from "@/lib/time";
import { cn } from "@/lib/utils";
import type { DayEntryDTO } from "@/server/day";
import { deleteManualEntryAction } from "@/app/(app)/timer-actions";

const DOT: Record<DayEntryDTO["category"], string> = {
  WORK: "bg-cat-work",
  BREAK: "bg-cat-break",
  WASTE: "bg-cat-waste",
  SLEEP: "bg-cat-sleep",
  LEISURE: "bg-cat-leisure",
};

const SOURCE_LABELS: Record<DayEntryDTO["source"], string> = { TIMER: "تایمر", MANUAL: "دستی", AUTO: "خودکار" };

export function DayEntries({ entries, now, locked }: { entries: DayEntryDTO[]; now: number; locked: boolean }) {
  const [pending, startTransition] = useTransition();
  const sorted = [...entries].sort((a, b) => b.start - a.start);

  if (sorted.length === 0) {
    return <EmptyState icon={Clock} title="امروز هنوز چیزی ثبت نشده است." description="یک جلسهٔ تمرکز شروع کنید یا زمان را دستی ثبت کنید." className="py-6" />;
  }

  return (
    <ul className="divide-y divide-border">
      {sorted.map((e) => {
        const end = e.end ?? now;
        return (
          <li key={e.id} className="flex items-center gap-3 py-2.5">
            <span className={cn("size-2.5 shrink-0 rounded-full", DOT[e.category])} />
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 text-sm font-medium">
                {CATEGORY_LABELS[e.category]}
                <span className="text-xs font-normal text-muted-foreground">{SOURCE_LABELS[e.source]}</span>
                {e.noSocialMedia ? (
                  <span className="flex items-center gap-0.5 text-xs font-normal text-cat-work">
                    <Check className="size-3" /> بدون شبکهٔ اجتماعی
                  </span>
                ) : null}
              </p>
              <p className="truncate text-xs text-muted-foreground">
                {formatJalali(e.start, "HH:mm")}–{e.end ? formatJalali(e.end, "HH:mm") : "اکنون"} · {formatDuration((end - e.start) / 60_000)}
                {e.summary ? ` · ${e.summary}` : ""}
                {e.taskTitle ? ` · ${e.taskTitle}` : ""}
              </p>
            </div>
            {e.source === "MANUAL" ? (
              locked ? (
                <Lock className="size-4 text-muted-foreground" aria-label="قفل" />
              ) : (
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-8 text-muted-foreground hover:text-destructive"
                  aria-label="حذف"
                  disabled={pending}
                  onClick={() =>
                    startTransition(async () => {
                      const res = await deleteManualEntryAction(e.id);
                      if (!res.ok) toast.error(res.error);
                      else toast.success("حذف شد.");
                    })
                  }
                >
                  <Trash2 className="size-4" />
                </Button>
              )
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
