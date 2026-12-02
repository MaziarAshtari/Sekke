"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { computeSessionCoins, type SessionRules } from "@/lib/rules/coins";
import { formatCoins, formatNumber } from "@/lib/format";
import { finishFocusAction } from "@/app/(app)/timer-actions";

export function FinishSessionDialog({
  open,
  onOpenChange,
  elapsedMs,
  completed,
  sessionNumber,
  rules,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  elapsedMs: number;
  completed: boolean;
  sessionNumber: number;
  rules: SessionRules;
}) {
  const [summary, setSummary] = useState("");
  const [noSocial, setNoSocial] = useState(false);
  const [pending, startTransition] = useTransition();
  const preview = computeSessionCoins({ durationMs: elapsedMs, sessionNumber, noSocialMedia: noSocial, rules });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await finishFocusAction({ summary, noSocialMedia: noSocial });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      const c = res.data.coins;
      if (c.total > 0) toast.success(`+${formatCoins(c.total)} سکه`, { description: "آفرین! استراحت شروع شد." });
      else toast.info("جلسه ثبت شد", { description: "جلسه‌های کوتاه‌تر از حد نصاب سکه ندارند. استراحت شروع شد." });
      setSummary("");
      setNoSocial(false);
      onOpenChange(false);
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="space-y-5">
          <DialogHeader>
            <DialogTitle>{completed ? "جلسه تمام شد 🎉" : "پایان زودتر جلسه"}</DialogTitle>
            <DialogDescription>
              {formatNumber(preview.minutes)} دقیقه تمرکز. در یک خط بنویسید چه کاری انجام دادید.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2">
            <Label htmlFor="summary">خلاصهٔ جلسه</Label>
            <Input
              id="summary"
              value={summary}
              onChange={(e) => setSummary(e.target.value.replace(/[\r\n]/g, " "))}
              maxLength={200}
              required
              autoFocus
              placeholder="مثلاً: فصل دوم گزارش را نوشتم"
            />
          </div>

          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border p-3 transition-colors hover:bg-muted/50">
            <Checkbox checked={noSocial} onCheckedChange={(v) => setNoSocial(v === true)} className="mt-0.5" />
            <span className="text-sm leading-6">
              در این جلسه شبکه‌های اجتماعی را چک نکردم
              {preview.qualifies ? (
                <span className="ms-1 text-xs text-muted-foreground">(+{formatCoins(rules.noSocialMediaBonus)} سکه)</span>
              ) : null}
            </span>
          </label>

          <div className="flex items-center justify-between rounded-xl bg-coin/10 px-4 py-3">
            <span className="flex items-center gap-2 text-sm">
              <Sparkles className="size-4 text-coin" />
              سکهٔ این جلسه
              {preview.multiplied ? <span className="text-xs text-muted-foreground">(×{formatNumber(rules.sessionMultiplier, 2)})</span> : null}
            </span>
            <span className="tabular text-xl font-black text-coin">{formatCoins(preview.total)}</span>
          </div>
          {!preview.qualifies ? (
            <p className="text-xs text-muted-foreground">
              جلسه‌های کوتاه‌تر از {formatNumber(rules.minSessionMinutes)} دقیقه سکه ندارند.
            </p>
          ) : null}

          <DialogFooter>
            <Button type="submit" className="w-full font-bold" disabled={pending || summary.trim().length === 0}>
              {pending ? <Loader2 className="size-4 animate-spin" /> : null}
              ثبت و شروع استراحت
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
