"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Ban, CheckCircle2, Loader2, Lock, Pencil, Play, Plus, Timer as TimerIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatCoins, formatDuration, formatNumber, toEnDigits } from "@/lib/format";
import { formatJalali } from "@/lib/time";
import { TASK_STATUS_LABELS } from "@/lib/labels";
import { estimateMinutesFromHours, taskReward } from "@/lib/rules/tasks";
import { requestNotifications, unlockAudio } from "@/lib/client/alerts";
import { cancelTaskAction, completeTaskAction, createTaskAction, updateTaskAction, type CompleteResult } from "@/app/(app)/tasks/actions";
import { startFocusAction } from "@/app/(app)/timer-actions";
import type { TaskView } from "@/server/tasks";
import { cn } from "@/lib/utils";

/** Progress bar of linked work against the estimate, with a marker at the reward threshold. */
export function TaskProgress({ task, compact = false }: { task: TaskView; compact?: boolean }) {
  const pct = Math.min(100, task.check.progress * 100);
  const threshold = task.minWorkRatio * 100;
  return (
    <div className="space-y-1.5">
      <div className={cn("relative w-full overflow-hidden rounded-full bg-muted", compact ? "h-2" : "h-3")}>
        <div
          className={cn("h-full rounded-full transition-[width]", task.check.eligible ? "bg-cat-work" : "bg-cat-break")}
          style={{ width: `${pct}%` }}
        />
        <div
          className="absolute inset-y-0 w-0.5 bg-foreground/50"
          style={{ insetInlineStart: `${threshold}%` }}
          title={`حد پاداش: ${formatNumber(threshold)}٪`}
        />
      </div>
      <div className="flex justify-between text-xs text-muted-foreground">
        <span className="tabular">
          {formatDuration(task.workMinutes)} از {formatDuration(task.estimateMinutes)}
        </span>
        <span className="tabular">{formatNumber(task.check.progress * 100)}٪</span>
      </div>
    </div>
  );
}

const STATUS_VARIANT = { OPEN: "secondary", DONE: "default", CANCELLED: "outline" } as const;

export function TaskCard({ task }: { task: TaskView }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [shortfall, setShortfall] = useState<Extract<CompleteResult, { status: "shortfall" }> | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const open = task.status === "OPEN";

  function focus() {
    unlockAudio();
    void requestNotifications();
    startTransition(async () => {
      const res = await startFocusAction(task.id);
      if (!res.ok) toast.error(res.error);
      else router.push("/timer");
    });
  }

  function complete(withoutReward: boolean) {
    startTransition(async () => {
      const res = await completeTaskAction(task.id, withoutReward);
      if (!res.ok) return void toast.error(res.error);
      const d = res.data;
      if (d.status === "shortfall") return setShortfall(d);
      setShortfall(null);
      if (d.status === "rewarded") toast.success(`+${formatCoins(d.coins)} سکه`, { description: `«${task.title}» انجام شد. آفرین!` });
      else toast.info("کار بدون پاداش بسته شد.");
    });
  }

  function cancel() {
    startTransition(async () => {
      const res = await cancelTaskAction(task.id);
      setCancelOpen(false);
      if (!res.ok) toast.error(res.error);
      else toast.info("کار لغو شد.");
    });
  }

  return (
    <Card className={cn(!open && "opacity-80")}>
      <CardContent className="space-y-4 py-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <p className="font-bold leading-7">{task.title}</p>
            {task.description ? <p className="whitespace-pre-line text-sm text-muted-foreground">{task.description}</p> : null}
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1.5">
            <Badge variant={STATUS_VARIANT[task.status]}>{TASK_STATUS_LABELS[task.status]}</Badge>
            {task.running ? (
              <Badge variant="secondary" className="gap-1 text-cat-work">
                <TimerIcon className="size-3" /> در جلسه
              </Badge>
            ) : null}
          </div>
        </div>

        <TaskProgress task={task} />

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span className="flex items-center gap-1">
            <Lock className="size-3" /> تخمین {formatDuration(task.estimateMinutes)}
          </span>
          <span>
            پاداش{" "}
            <span className={cn("tabular font-bold", task.rewarded ? "text-cat-work" : "text-coin")}>{formatCoins(task.rewardCoins)}</span>{" "}
            سکه
            {task.status === "DONE" ? (task.rewarded ? " (پرداخت شد)" : " (بدون پاداش)") : null}
          </span>
          {open && !task.check.eligible ? (
            <span>برای پاداش: {formatDuration(Math.ceil(task.check.shortfallMinutes))} کار دیگر</span>
          ) : null}
          {task.closedAt ? <span>{formatJalali(task.closedAt, "d MMMM HH:mm")}</span> : null}
        </div>

        {open ? (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={focus} disabled={pending || task.running}>
              <Play className="size-4" /> تمرکز روی این کار
            </Button>
            <Button size="sm" variant="secondary" onClick={() => complete(false)} disabled={pending || task.running}>
              {pending ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />} انجام شد
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditOpen(true)} disabled={pending}>
              <Pencil className="size-4" /> ویرایش
            </Button>
            <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => setCancelOpen(true)} disabled={pending || task.running}>
              <Ban className="size-4" /> لغو
            </Button>
          </div>
        ) : null}
      </CardContent>

      <Dialog open={shortfall !== null} onOpenChange={(o) => (o ? null : setShortfall(null))}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>هنوز به حد پاداش نرسیده</DialogTitle>
            <DialogDescription>
              برای پاداش {formatCoins(task.rewardCoins)} سکه دست‌کم {formatDuration(shortfall?.requiredMinutes ?? 0)} کار واقعی لازم است (
              {formatNumber(task.minWorkRatio * 100)}٪ تخمین). تاکنون {formatDuration(shortfall?.workMinutes ?? 0)} کار کرده‌اید.
            </DialogDescription>
          </DialogHeader>
          <p className="rounded-xl bg-muted p-3 text-center text-sm">
            کمبود: <span className="font-bold text-destructive">{formatDuration(Math.ceil(shortfall?.shortfallMinutes ?? 0))}</span>
          </p>
          <DialogFooter className="gap-2">
            <Button
              onClick={() => {
                setShortfall(null);
                focus();
              }}
              disabled={pending}
            >
              <Play className="size-4" /> ادامهٔ کار
            </Button>
            <Button variant="outline" onClick={() => complete(true)} disabled={pending}>
              بستن بدون پاداش
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={cancelOpen} onOpenChange={setCancelOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>لغو کار؟</DialogTitle>
            <DialogDescription>کار لغوشده هیچ پاداشی ندارد و دوباره باز نمی‌شود.</DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="destructive" onClick={cancel} disabled={pending}>
              لغو کار
            </Button>
            <Button variant="secondary" onClick={() => setCancelOpen(false)}>
              بازگشت
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {editOpen ? <EditTaskDialog task={task} onClose={() => setEditOpen(false)} /> : null}
    </Card>
  );
}

function EditTaskDialog({ task, onClose }: { task: TaskView; onClose: () => void }) {
  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description ?? "");
  const [pending, startTransition] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await updateTaskAction({ id: task.id, title, description });
      if (!res.ok) return void toast.error(res.error);
      toast.success("کار ویرایش شد.");
      onClose();
    });
  }

  return (
    <Dialog open onOpenChange={(o) => (o ? null : onClose())}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>ویرایش کار</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor={`title-${task.id}`}>عنوان</Label>
            <Input id={`title-${task.id}`} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} required />
          </div>
          <div className="space-y-2">
            <Label htmlFor={`desc-${task.id}`}>توضیحات</Label>
            <Textarea id={`desc-${task.id}`} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} rows={3} />
          </div>
          <div className="space-y-2">
            <Label className="flex items-center gap-1.5">
              <Lock className="size-3.5" /> تخمین (قفل)
            </Label>
            <Input value={formatDuration(task.estimateMinutes)} disabled readOnly />
            <p className="text-xs text-muted-foreground">تخمین هنگام ساخت کار قفل شده و قابل تغییر نیست.</p>
          </div>
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending ? <Loader2 className="size-4 animate-spin" /> : null} ذخیره
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function CreateTaskForm({ coinsPerHour, minWorkRatio }: { coinsPerHour: number; minWorkRatio: number }) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [hours, setHours] = useState("1");
  const [pending, startTransition] = useTransition();
  const minutes = estimateMinutesFromHours(Number(toEnDigits(hours).replace("٫", ".")));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await createTaskAction({ title, description, estimateHours: hours });
      if (!res.ok) return void toast.error(res.error);
      toast.success("کار ساخته شد.", { description: "تخمین از این لحظه قفل است." });
      setTitle("");
      setDescription("");
      setHours("1");
    });
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-[1fr_9rem]">
        <div className="space-y-2">
          <Label htmlFor="task-title">عنوان کار</Label>
          <Input id="task-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} required placeholder="مثلاً: نوشتن فصل سوم" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="task-hours">تخمین (ساعت)</Label>
          <Input
            id="task-hours"
            value={hours}
            onChange={(e) => setHours(e.target.value)}
            inputMode="decimal"
            dir="ltr"
            required
            aria-invalid={minutes === null}
          />
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="task-desc">توضیحات (اختیاری)</Label>
        <Textarea id="task-desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} rows={2} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          {minutes !== null ? (
            <>
              پاداش: <span className="font-bold text-coin">{formatCoins(taskReward(minutes, coinsPerHour))}</span> سکه، به شرط دست‌کم{" "}
              {formatDuration(minutes * minWorkRatio)} کار واقعی. تخمین پس از ساخت قفل می‌شود.
            </>
          ) : (
            <span className="text-destructive">تخمین باید بین ۱۵ دقیقه و ۲۰۰ ساعت باشد.</span>
          )}
        </p>
        <Button type="submit" disabled={pending || minutes === null}>
          {pending ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />} افزودن کار
        </Button>
      </div>
    </form>
  );
}
