import Link from "next/link";
import type { Metadata } from "next";
import { ListTodo } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/page-header";
import { CreateTaskForm, TaskCard } from "@/components/tasks/task-card";
import { formatNumber } from "@/lib/format";
import { TASK_STATUS_LABELS } from "@/lib/labels";
import { requireSession } from "@/server/auth/session";
import { requestTime } from "@/server/day";
import { getSettings } from "@/server/settings";
import { countTasks, listTasks, type TaskView } from "@/server/tasks";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "کارها" };

const TABS: { key: TaskView["status"]; param?: string }[] = [
  { key: "OPEN" },
  { key: "DONE", param: "done" },
  { key: "CANCELLED", param: "cancelled" },
];

export default async function TasksPage({ searchParams }: PageProps<"/tasks">) {
  await requireSession();
  const sp = (await searchParams) as { status?: string };
  const status: TaskView["status"] = sp.status === "done" ? "DONE" : sp.status === "cancelled" ? "CANCELLED" : "OPEN";
  const [tasks, counts, settings] = await Promise.all([listTasks(status, requestTime()), countTasks(), getSettings()]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="کارها"
        description={`هر ساعت تخمین ${formatNumber(settings.coinsPerTaskHour, 2)} سکه؛ پاداش فقط با دست‌کم ${formatNumber(settings.taskMinWorkRatio * 100)}٪ کار واقعی.`}
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">کار جدید</CardTitle>
        </CardHeader>
        <CardContent>
          <CreateTaskForm coinsPerHour={settings.coinsPerTaskHour} minWorkRatio={settings.taskMinWorkRatio} />
        </CardContent>
      </Card>

      <div className="inline-flex rounded-xl bg-muted p-1">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={t.param ? `/tasks?status=${t.param}` : "/tasks"}
            aria-current={status === t.key ? "page" : undefined}
            className={cn(
              "rounded-lg px-4 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              status === t.key ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {TASK_STATUS_LABELS[t.key]} <span className="tabular text-xs">({formatNumber(counts[t.key])})</span>
          </Link>
        ))}
      </div>

      {tasks.length === 0 ? (
        <EmptyState
          icon={ListTodo}
          title="کاری در این فهرست نیست."
          description={status === "OPEN" ? "یک کار با تخمین زمان بسازید؛ با تمام کردنش پاداش می‌گیرید." : undefined}
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {tasks.map((t) => (
            <TaskCard key={t.id} task={t} />
          ))}
        </div>
      )}
    </div>
  );
}
