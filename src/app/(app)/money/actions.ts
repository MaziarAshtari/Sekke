"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { requireSession } from "@/server/auth/session";
import { formatCoins } from "@/lib/format";
import { parseJalaliInput } from "@/lib/jalali";
import { parseAmount } from "@/lib/rules/money";
import { ESSENTIAL_CATEGORIES } from "@/lib/rules/reconcile";
import { createEssential, createFunPurchase, createIncome, deleteMoneyEntry, MoneyError, recordInvestment } from "@/server/money";
import type { ActionResult } from "@/app/(app)/timer-actions";

const MAX_AMOUNT = 1e13;

const amount = z
  .string()
  .transform((s) => parseAmount(s))
  .pipe(z.number({ error: "مبلغ نامعتبر است." }).positive("مبلغ باید بیشتر از صفر باشد.").max(MAX_AMOUNT, "مبلغ بیش از حد بزرگ است."));
const optionalAmount = z
  .string()
  .optional()
  .transform((s) => (s && s.trim() ? parseAmount(s) : null))
  .pipe(z.number({ error: "مبلغ پایه نامعتبر است." }).min(0, "مبلغ پایه نمی‌تواند منفی باشد.").nullable());
const date = z
  .string()
  .transform((s) => parseJalaliInput(s))
  .pipe(z.string({ error: "تاریخ نامعتبر است (مثلاً ۱۴۰۵/۰۹/۱۱)." }));
const text = (max: number, required = false) => {
  const base = z.string().trim().max(max, `حداکثر ${max} نویسه.`);
  return required ? base.min(1, "این فیلد الزامی است.") : base.optional();
};

function errorMessage(err: MoneyError): string {
  switch (err.code) {
    case "day_locked":
      return "روز این ثبت قفل شده و حذف نمی‌شود؛ برای اصلاح یک ثبت جدید بزنید.";
    case "not_found":
      return "ثبت پیدا نشد.";
    case "no_reference":
      return "هنوز مبلغ مرجعی نیست؛ ابتدا درآمدی ثبت کنید.";
    case "linked":
      return "این ثبت به تراکنش بانکی وصل است و حذف نمی‌شود.";
    case "invalid":
      return "تاریخ آینده یا مبلغ پایهٔ بیشتر از مبلغ مجاز نیست.";
    case "quote_changed":
      return `مبلغ مرجع تغییر کرده؛ هزینهٔ جدید ${formatCoins(err.detail?.coins ?? 0)} سکه است.`;
    case "insufficient_balance":
      return "سکهٔ کافی ندارید.";
  }
}

async function run<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  await requireSession();
  try {
    const data = await fn();
    refresh();
    return { ok: true, data };
  } catch (err) {
    if (err instanceof MoneyError) return { ok: false, error: errorMessage(err) };
    console.error("[actions] Money action failed", err);
    return { ok: false, error: "خطای غیرمنتظره رخ داد." };
  }
}

function firstIssue(err: z.ZodError) {
  return err.issues[0]?.message ?? "ورودی نامعتبر است.";
}

const incomeSchema = z.object({ amount, source: text(120, true), date, note: text(500) });

export async function createIncomeAction(input: z.input<typeof incomeSchema>): Promise<ActionResult> {
  const p = incomeSchema.safeParse(input);
  if (!p.success) return { ok: false, error: firstIssue(p.error) };
  return run(async () => {
    await createIncome({ amount: p.data.amount, source: p.data.source as string, date: p.data.date, note: p.data.note });
    return undefined;
  });
}

const essentialSchema = z.object({ amount, category: z.enum(ESSENTIAL_CATEGORIES), date, description: text(200) });

export async function createEssentialAction(input: z.input<typeof essentialSchema>): Promise<ActionResult> {
  const p = essentialSchema.safeParse(input);
  if (!p.success) return { ok: false, error: firstIssue(p.error) };
  return run(async () => {
    await createEssential(p.data);
    return undefined;
  });
}

const investmentSchema = z.object({ amount, date, description: text(200) });

export async function recordInvestmentAction(input: z.input<typeof investmentSchema>): Promise<ActionResult> {
  const p = investmentSchema.safeParse(input);
  if (!p.success) return { ok: false, error: firstIssue(p.error) };
  return run(async () => {
    await recordInvestment(p.data);
    return undefined;
  });
}

const funSchema = z.object({
  amount,
  baseline: optionalAmount,
  description: text(200, true),
  date,
  expectedCoins: z.number().min(0),
  allowDebt: z.boolean(),
});

export type FunResult =
  | { status: "created"; coins: number; balanceAfter: number }
  | { status: "quote_changed"; coins: number }
  | { status: "needs_debt_confirmation"; coins: number; balance: number };

export async function createFunPurchaseAction(input: z.input<typeof funSchema>): Promise<ActionResult<FunResult>> {
  const p = funSchema.safeParse(input);
  if (!p.success) return { ok: false, error: firstIssue(p.error) };
  if (p.data.baseline !== null && p.data.baseline > p.data.amount) return { ok: false, error: "مبلغ پایه نمی‌تواند از مبلغ خرید بیشتر باشد." };
  await requireSession();
  try {
    const res = await createFunPurchase({ ...p.data, description: p.data.description as string });
    refresh();
    return { ok: true, data: { status: "created", coins: res.coins, balanceAfter: res.balanceAfter } };
  } catch (err) {
    if (err instanceof MoneyError && err.code === "quote_changed") return { ok: true, data: { status: "quote_changed", coins: err.detail!.coins! } };
    if (err instanceof MoneyError && err.code === "insufficient_balance") {
      return { ok: true, data: { status: "needs_debt_confirmation", coins: err.detail!.coins!, balance: err.detail!.balance! } };
    }
    if (err instanceof MoneyError) return { ok: false, error: errorMessage(err) };
    console.error("[actions] Fun purchase failed", err);
    return { ok: false, error: "خطای غیرمنتظره رخ داد." };
  }
}

export async function deleteMoneyEntryAction(type: "income" | "expense", id: string): Promise<ActionResult> {
  if (!z.uuid().safeParse(id).success || (type !== "income" && type !== "expense")) return { ok: false, error: "شناسه نامعتبر است." };
  return run(async () => {
    await deleteMoneyEntry(type, id);
    return undefined;
  });
}
