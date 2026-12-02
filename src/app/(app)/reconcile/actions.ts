"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { requireSession } from "@/server/auth/session";
import { decisionSchema, type ColumnMapping, type Decision } from "@/lib/rules/reconcile";
import {
  analyzeImport,
  cancelImport,
  commitImport,
  loadImportPreview,
  previewImport,
  ReconcileError,
  type Analysis,
  type ImportPreview,
  type PlanSummary,
} from "@/server/reconcile";
import type { ActionResult } from "@/app/(app)/timer-actions";

export async function reconcileErrorMessage(code: string): Promise<string> {
  switch (code) {
    case "invalid_file":
      return "فایل اکسل (.xlsx) معتبر نیست.";
    case "too_large":
      return "حجم فایل بیش از ۵ مگابایت است.";
    case "not_found":
      return "این بارگذاری پیدا نشد؛ دوباره فایل را بارگذاری کنید.";
    case "not_pending":
      return "این بارگذاری قبلاً بسته شده است.";
    case "invalid_mapping":
      return "نگاشت ستون‌ها کامل نیست: تاریخ و مبلغ (یا برداشت و واریز) لازم است.";
    case "undecided":
      return "همهٔ تراکنش‌های تطبیق‌نیافته باید دسته‌بندی شوند.";
    case "no_reference":
      return "مبلغ مرجع صفر است؛ برای خرید تفریحی ابتدا درآمدی ثبت کنید یا واریزی را درآمد بزنید.";
    case "quote_changed":
      return "مبلغ مرجع یا داده‌ها تغییر کرده‌اند؛ پیش‌نمایش به‌روز شد، دوباره بررسی و تأیید کنید.";
    default:
      return "خطای غیرمنتظره رخ داد.";
  }
}

async function run<T>(fn: () => Promise<T>, refreshAfter = false): Promise<ActionResult<T>> {
  await requireSession();
  try {
    const data = await fn();
    if (refreshAfter) refresh();
    return { ok: true, data };
  } catch (err) {
    if (err instanceof ReconcileError) return { ok: false, error: await reconcileErrorMessage(err.code) };
    console.error("[actions] Reconciliation action failed", err);
    return { ok: false, error: "خطای غیرمنتظره رخ داد." };
  }
}

const uuid = z.uuid();
const rowKey = z.string().regex(/^[0-9a-f]{64}$/);
const decisions = z.record(rowKey, decisionSchema);
const unmatchList = z.array(rowKey).max(10_000);

function parseDecisions(input: unknown): Record<string, Decision> | null {
  const parsed = decisions.safeParse(input);
  return parsed.success ? parsed.data : null;
}

function parseUnmatch(input: unknown): string[] | null {
  const parsed = unmatchList.safeParse(input ?? []);
  return parsed.success ? parsed.data : null;
}

export async function loadImportAction(id: string): Promise<ActionResult<ImportPreview>> {
  if (!uuid.safeParse(id).success) return { ok: false, error: "شناسه نامعتبر است." };
  return run(() => loadImportPreview(id));
}

export async function analyzeImportAction(id: string, mapping: ColumnMapping): Promise<ActionResult<Analysis>> {
  if (!uuid.safeParse(id).success) return { ok: false, error: "شناسه نامعتبر است." };
  return run(() => analyzeImport(id, mapping));
}

/** `unmatch`: keys of rows whose automatic match the user undid; they need a category instead. */
export async function previewImportAction(
  id: string,
  mapping: ColumnMapping,
  input: Record<string, Decision>,
  unmatch: string[] = [],
): Promise<ActionResult<PlanSummary>> {
  const d = parseDecisions(input);
  const u = parseUnmatch(unmatch);
  if (!uuid.safeParse(id).success || !d || !u) return { ok: false, error: "ورودی نامعتبر است." };
  return run(() => previewImport(id, mapping, d, u));
}

export type CommitResult = { imported: number; duplicates: number; funCoins: number };

export async function commitImportAction(
  id: string,
  mapping: ColumnMapping,
  input: Record<string, Decision>,
  expectedFunCoins: number,
  unmatch: string[] = [],
): Promise<ActionResult<CommitResult>> {
  const d = parseDecisions(input);
  const u = parseUnmatch(unmatch);
  if (!uuid.safeParse(id).success || !d || !u || !Number.isFinite(expectedFunCoins)) return { ok: false, error: "ورودی نامعتبر است." };
  return run(() => commitImport(id, mapping, d, expectedFunCoins, u), true);
}

export async function cancelImportAction(id: string): Promise<ActionResult> {
  if (!uuid.safeParse(id).success) return { ok: false, error: "شناسه نامعتبر است." };
  return run(async () => {
    await cancelImport(id);
    return undefined;
  }, true);
}
