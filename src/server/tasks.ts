import "server-only";
import { Prisma, type Task, type TaskStatus } from "@/generated/prisma/client";
import { getDb, type DbOrTx } from "@/lib/db";
import { dayKeyOf } from "@/lib/time";
import { checkCompletion, linkedWorkMinutes, taskReward, type CompletionCheck } from "@/lib/rules/tasks";
import { MINUTE } from "@/lib/rules/intervals";
import { appendLedger } from "@/server/ledger";
import { getSettings } from "@/server/settings";
import { writeAudit } from "@/server/audit";
import { inTimerTx } from "@/server/timer";

export type TaskErrorCode = "not_found" | "not_open" | "estimate_locked" | "session_running" | "shortfall";

export class TaskError extends Error {
  constructor(
    public code: TaskErrorCode,
    public detail?: CompletionCheck & { workMinutes: number },
  ) {
    super(code);
    this.name = "TaskError";
  }
}

export type TaskInput = { title: string; description?: string | null; estimateMinutes: number };

/** Create a task. The estimate and the reward terms (from today's settings) are frozen here. */
export async function createTask(input: TaskInput) {
  return getDb().$transaction(async (tx) => {
    const settings = await getSettings(dayKeyOf(), tx);
    const task = await tx.task.create({
      data: {
        title: input.title,
        description: input.description || null,
        estimateMinutes: input.estimateMinutes,
        rewardCoins: new Prisma.Decimal(taskReward(input.estimateMinutes, settings.coinsPerTaskHour)),
        minWorkRatio: settings.taskMinWorkRatio,
      },
    });
    await writeAudit(tx, { action: "CREATE", entityType: "Task", entityId: task.id, after: task });
    return task;
  });
}

/**
 * Edit the title/description of an open task. The estimate cannot change: any attempt is
 * written to the audit log (outside the rejected change, so the record survives) and refused.
 */
export async function updateTask(id: string, input: { title: string; description?: string | null; estimateMinutes?: number }) {
  const db = getDb();
  const before = await db.task.findFirst({ where: { id, deletedAt: null } });
  if (!before) throw new TaskError("not_found");
  if (input.estimateMinutes !== undefined && input.estimateMinutes !== before.estimateMinutes) {
    await writeAudit(db, {
      action: "ESTIMATE_CHANGE_REJECTED",
      entityType: "Task",
      entityId: id,
      before: { estimateMinutes: before.estimateMinutes },
      after: { estimateMinutes: input.estimateMinutes },
    });
    console.warn(`[tasks] Rejected an attempt to change the estimate of task ${id}`);
    throw new TaskError("estimate_locked");
  }
  if (before.status !== "OPEN") throw new TaskError("not_open");
  return db.$transaction(async (tx) => {
    const after = await tx.task.update({
      where: { id },
      data: { title: input.title, description: input.description || null },
    });
    await writeAudit(tx, { action: "UPDATE", entityType: "Task", entityId: id, before, after });
    return after;
  });
}

async function workPieces(db: DbOrTx, taskIds: string[]) {
  if (taskIds.length === 0) return new Map<string, { start: number; end: number | null; plannedEnd: number | null }[]>();
  const rows = await db.timeEntry.findMany({
    where: { taskId: { in: taskIds }, category: "WORK", deletedAt: null },
    select: { taskId: true, startedAt: true, endedAt: true, plannedMinutes: true },
  });
  const map = new Map<string, { start: number; end: number | null; plannedEnd: number | null }[]>();
  for (const r of rows) {
    const list = map.get(r.taskId!) ?? [];
    const start = r.startedAt.getTime();
    list.push({ start, end: r.endedAt?.getTime() ?? null, plannedEnd: r.plannedMinutes ? start + r.plannedMinutes * MINUTE : null });
    map.set(r.taskId!, list);
  }
  return map;
}

/**
 * Finish a task. The reward (frozen at creation) is granted only if linked WORK time reaches
 * `minWorkRatio` of the estimate; otherwise `shortfall` is thrown unless `withoutReward` is set.
 * The ledger dedupe key `task:<id>` and the final DONE status make a second payment impossible.
 */
export async function completeTask(id: string, opts: { withoutReward?: boolean } = {}) {
  return inTimerTx(async (tx, now) => {
    const [task] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM task WHERE id = ${id}::uuid AND deleted_at IS NULL FOR UPDATE`;
    if (!task) throw new TaskError("not_found");
    const before = await tx.task.findUniqueOrThrow({ where: { id } });
    if (before.status === "DONE" || before.status === "CANCELLED") throw new TaskError("not_open");

    const pieces = (await workPieces(tx, [id])).get(id) ?? [];
    if (pieces.some((p) => p.end === null)) throw new TaskError("session_running");
    const workMinutes = linkedWorkMinutes(pieces, now);
    const check = checkCompletion({ estimateMinutes: before.estimateMinutes, workMinutes, minWorkRatio: before.minWorkRatio });
    if (!check.eligible && !opts.withoutReward) throw new TaskError("shortfall", { ...check, workMinutes });

    const reward = Number(before.rewardCoins);
    let rewarded = false;
    if (check.eligible && reward > 0) {
      const row = await appendLedger(tx, {
        delta: reward,
        reason: "TASK_COMPLETED",
        day: dayKeyOf(now),
        sourceType: "Task",
        sourceId: id,
        dedupeKey: `task:${id}`,
        note: `${Math.round(workMinutes)} of ${before.estimateMinutes} min worked`,
      });
      rewarded = row !== null;
    }
    const after = await tx.task.update({
      where: { id },
      data: { status: "DONE", completedAt: new Date(now), rewarded },
    });
    await writeAudit(tx, {
      action: "UPDATE",
      entityType: "Task",
      entityId: id,
      before,
      after,
      meta: { workMinutes: Math.round(workMinutes * 100) / 100, eligible: check.eligible, rewarded },
    });
    console.info(`[tasks] Task ${id} completed (${rewarded ? `+${reward} coins` : "no reward"})`);
    return { rewarded, coins: rewarded ? reward : 0, workMinutes };
  });
}

/** Cancel an open task. Cancelled tasks never earn anything. */
export async function cancelTask(id: string) {
  return inTimerTx(async (tx, now) => {
    const before = await tx.task.findFirst({ where: { id, deletedAt: null } });
    if (!before) throw new TaskError("not_found");
    if (before.status === "DONE" || before.status === "CANCELLED") throw new TaskError("not_open");
    const running = await tx.timeEntry.count({ where: { taskId: id, endedAt: null, deletedAt: null } });
    if (running > 0) throw new TaskError("session_running");
    const after = await tx.task.update({ where: { id }, data: { status: "CANCELLED", cancelledAt: new Date(now) } });
    await writeAudit(tx, { action: "UPDATE", entityType: "Task", entityId: id, before, after });
    return after;
  });
}

export type TaskView = {
  id: string;
  title: string;
  description: string | null;
  status: "OPEN" | "DONE" | "CANCELLED";
  estimateMinutes: number;
  rewardCoins: number;
  minWorkRatio: number;
  rewarded: boolean;
  workMinutes: number;
  running: boolean;
  check: CompletionCheck;
  createdAt: number;
  closedAt: number | null;
};

function toView(t: Task, pieces: { start: number; end: number | null; plannedEnd: number | null }[], now: number): TaskView {
  const workMinutes = linkedWorkMinutes(pieces, now);
  return {
    id: t.id,
    title: t.title,
    description: t.description,
    status: t.status === "IN_PROGRESS" ? "OPEN" : t.status,
    estimateMinutes: t.estimateMinutes,
    rewardCoins: Number(t.rewardCoins),
    minWorkRatio: t.minWorkRatio,
    rewarded: t.rewarded,
    workMinutes,
    running: pieces.some((p) => p.end === null),
    check: checkCompletion({ estimateMinutes: t.estimateMinutes, workMinutes, minWorkRatio: t.minWorkRatio }),
    createdAt: t.createdAt.getTime(),
    closedAt: (t.completedAt ?? t.cancelledAt)?.getTime() ?? null,
  };
}

const STATUS_FILTER: Record<TaskView["status"], TaskStatus[]> = {
  OPEN: ["OPEN", "IN_PROGRESS"],
  DONE: ["DONE"],
  CANCELLED: ["CANCELLED"],
};

export async function listTasks(status: TaskView["status"], now: number = Date.now(), db: DbOrTx = getDb()): Promise<TaskView[]> {
  const tasks = await db.task.findMany({
    where: { deletedAt: null, status: { in: STATUS_FILTER[status] } },
    orderBy: status === "OPEN" ? { createdAt: "desc" } : [{ completedAt: "desc" }, { cancelledAt: "desc" }],
  });
  const pieces = await workPieces(db, tasks.map((t) => t.id));
  return tasks.map((t) => toView(t, pieces.get(t.id) ?? [], now));
}

export async function countTasks(db: DbOrTx = getDb()) {
  const rows = await db.task.groupBy({ by: ["status"], where: { deletedAt: null }, _count: true });
  const counts = { OPEN: 0, DONE: 0, CANCELLED: 0 };
  for (const r of rows) counts[r.status === "IN_PROGRESS" ? "OPEN" : r.status] += r._count;
  return counts;
}

/** Open tasks for the dashboard: the ones closest to their reward first, then the newest. */
export async function topOpenTasks(limit = 5, now: number = Date.now()): Promise<TaskView[]> {
  const open = await listTasks("OPEN", now);
  return open.sort((a, b) => b.check.progress - a.check.progress || b.createdAt - a.createdAt).slice(0, limit);
}
