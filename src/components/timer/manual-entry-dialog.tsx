"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { addManualEntryAction } from "@/app/(app)/timer-actions";

const CATEGORIES = [
  { value: "WASTE", label: "اتلاف", color: "bg-cat-waste" },
  { value: "BREAK", label: "استراحت", color: "bg-cat-break" },
  { value: "WORK", label: "کار", color: "bg-cat-work" },
] as const;

const pad = (n: number) => String(n).padStart(2, "0");

/** Current Tehran wall-clock time shifted by `deltaMinutes`, as HH:mm. */
function tehranHHmm(deltaMinutes = 0) {
  const d = new Date(Date.now() + deltaMinutes * 60_000);
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Tehran", hour: "2-digit", minute: "2-digit", hour12: false })
    .formatToParts(d)
    .reduce<Record<string, string>>((acc, p) => ({ ...acc, [p.type]: p.value }), {});
  return `${pad(Number(parts.hour) % 24)}:${parts.minute}`;
}

export function ManualEntryDialog({
  open,
  onOpenChange,
  defaultCategory = "WASTE",
  windowMinutes,
  remainingMinutes,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultCategory?: (typeof CATEGORIES)[number]["value"];
  windowMinutes: number;
  remainingMinutes: number;
}) {
  const [category, setCategory] = useState<string>(defaultCategory);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [pending, startTransition] = useTransition();

  function handleOpenChange(next: boolean) {
    if (next) {
      setCategory(defaultCategory);
      setStart(tehranHHmm(-15));
      setEnd(tehranHHmm(0));
    }
    onOpenChange(next);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await addManualEntryAction({ category, start, end });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("ثبت شد.");
      onOpenChange(false);
    });
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="space-y-5">
          <DialogHeader>
            <DialogTitle>ثبت دستی زمان</DialogTitle>
            <DialogDescription>
              فقط برای {formatNumber(windowMinutes)} دقیقهٔ اخیر. باقی‌ماندهٔ ثبت دستی امروز: {formatNumber(remainingMinutes)} دقیقه.
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="دسته">
            {CATEGORIES.map((c) => (
              <button
                key={c.value}
                type="button"
                role="radio"
                aria-checked={category === c.value}
                onClick={() => setCategory(c.value)}
                className={cn(
                  "flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-medium transition-colors",
                  category === c.value ? "border-primary bg-primary/10" : "border-border hover:bg-muted/50",
                )}
              >
                <span className={cn("size-2.5 rounded-full", c.color)} />
                {c.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="manual-start">از ساعت</Label>
              <Input id="manual-start" type="time" value={start} onChange={(e) => setStart(e.target.value)} required dir="ltr" className="h-11" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="manual-end">تا ساعت</Label>
              <Input id="manual-end" type="time" value={end} onChange={(e) => setEnd(e.target.value)} required dir="ltr" className="h-11" />
            </div>
          </div>
          {category === "WORK" ? (
            <p className="text-xs text-muted-foreground">کار ثبت‌شدهٔ دستی سکهٔ جلسه ندارد؛ فقط زمان روز را کامل می‌کند.</p>
          ) : null}

          <DialogFooter>
            <Button type="submit" className="w-full font-bold" disabled={pending || remainingMinutes <= 0}>
              {pending ? <Loader2 className="size-4 animate-spin" /> : null}
              ثبت
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
