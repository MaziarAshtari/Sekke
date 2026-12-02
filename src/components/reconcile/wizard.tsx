"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, CheckCircle2, FileUp, Link2, Loader2, Undo2, Unlink, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CoinAmount } from "@/components/leisure/leisure";
import { apiFetch } from "@/lib/api-client";
import { formatCoins, formatMoney, formatNumber, toFaDigits } from "@/lib/format";
import { BANK_CATEGORY_LABELS, ESSENTIAL_CATEGORY_LABELS, MONEY_KIND_LABELS } from "@/lib/labels";
import { parseAmount } from "@/lib/rules/money";
import {
  CREDIT_CATEGORIES,
  DEBIT_CATEGORIES,
  ESSENTIAL_CATEGORIES,
  headersOf,
  type ColumnMapping,
  type ColumnRef,
  type Decision,
  type EssentialCategoryKey,
} from "@/lib/rules/reconcile";
import { formatJalaliDay } from "@/lib/time";
import {
  analyzeImportAction,
  cancelImportAction,
  commitImportAction,
  loadImportAction,
  previewImportAction,
} from "@/app/(app)/reconcile/actions";
import type { Analysis, AnalyzedRow, ImportPreview, PlanSummary } from "@/server/reconcile";
import { cn } from "@/lib/utils";

const UPLOAD_ERRORS: Record<string, string> = {
  invalid_file: "فایل اکسل (.xlsx) معتبر نیست.",
  too_large: "حجم فایل بیش از ۵ مگابایت است.",
};

type Step = { name: "upload" } | { name: "mapping"; preview: ImportPreview } | { name: "review"; preview: ImportPreview; mapping: ColumnMapping; analysis: Analysis };

export function ReconcileWizard({ pending, currency }: { pending: { id: string; fileName: string } | null; currency: string }) {
  const [step, setStep] = useState<Step>({ name: "upload" });
  const router = useRouter();

  const reset = () => {
    setStep({ name: "upload" });
    router.refresh();
  };

  if (step.name === "mapping") {
    return (
      <MappingStep
        preview={step.preview}
        onCancel={reset}
        onAnalyzed={(mapping, analysis) => setStep({ name: "review", preview: step.preview, mapping, analysis })}
      />
    );
  }
  if (step.name === "review") {
    return (
      <ReviewStep
        importId={step.preview.id}
        mapping={step.mapping}
        analysis={step.analysis}
        currency={currency}
        onBack={() => setStep({ name: "mapping", preview: { ...step.preview, mapping: step.mapping } })}
        onDone={reset}
      />
    );
  }
  return <UploadStep pending={pending} onPreview={(preview) => setStep({ name: "mapping", preview })} />;
}

// ---------------------------------------------------------------------------

function UploadStep({ pending, onPreview }: { pending: { id: string; fileName: string } | null; onPreview: (p: ImportPreview) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, startTransition] = useTransition();
  const router = useRouter();

  function upload(file: File) {
    startTransition(async () => {
      const form = new FormData();
      form.set("file", file);
      try {
        const res = await apiFetch("/api/reconcile/upload", { method: "POST", body: form });
        const body = await res.json();
        if (!res.ok) return void toast.error(UPLOAD_ERRORS[body.error] ?? "بارگذاری ناموفق بود.");
        onPreview(body as ImportPreview);
      } catch {
        toast.error("بارگذاری ناموفق بود.");
      } finally {
        if (input.current) input.current.value = "";
      }
    });
  }

  function resume() {
    if (!pending) return;
    startTransition(async () => {
      const res = await loadImportAction(pending.id);
      if (!res.ok) return void toast.error(res.error);
      onPreview(res.data);
    });
  }

  function discard() {
    if (!pending) return;
    startTransition(async () => {
      const res = await cancelImportAction(pending.id);
      if (!res.ok) toast.error(res.error);
      else router.refresh();
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">۱. بارگذاری صورت‌حساب</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {pending ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed p-3 text-sm">
            <span>
              بارگذاری ناتمام: <b dir="ltr">{pending.fileName}</b>
            </span>
            <div className="flex gap-2">
              <Button size="sm" onClick={resume} disabled={busy}>
                ادامه
              </Button>
              <Button size="sm" variant="ghost" onClick={discard} disabled={busy}>
                <X className="size-4" /> لغو و حذف فایل
              </Button>
            </div>
          </div>
        ) : null}
        <p className="text-sm text-muted-foreground">
          فایل اکسل (.xlsx) صورت‌حساب بلو بانک را انتخاب کنید (حداکثر ۵ مگابایت). فایل بیرون از مخزن نگه‌داری و پس از ثبت موفق حذف می‌شود.
        </p>
        <input
          ref={input}
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) upload(f);
          }}
        />
        <Button onClick={() => input.current?.click()} disabled={busy}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <FileUp className="size-4" />} انتخاب فایل
        </Button>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------

const NONE = "__none__";

const FIELD_LABELS: Record<"date" | "time" | "description" | "balance" | "amount" | "debit" | "credit", string> = {
  date: "تاریخ",
  time: "ساعت",
  description: "شرح",
  balance: "مانده",
  amount: "مبلغ (منفی = برداشت)",
  debit: "برداشت",
  credit: "واریز",
};

function ColumnSelect({
  field,
  value,
  headers,
  required,
  onChange,
}: {
  field: keyof typeof FIELD_LABELS;
  value: ColumnRef;
  headers: string[];
  required?: boolean;
  onChange: (v: ColumnRef) => void;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs">
        {FIELD_LABELS[field]} {required ? null : <span className="text-muted-foreground">(اختیاری)</span>}
      </Label>
      <Select
        dir="rtl"
        value={value ? String(value.index) : NONE}
        onValueChange={(v) => onChange(v === NONE ? null : { index: Number(v), header: headers[Number(v)] ?? "" })}
      >
        <SelectTrigger className="w-full" aria-invalid={required && !value}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>—</SelectItem>
          {headers.map((h, i) => (
            <SelectItem key={i} value={String(i)}>
              {h || `ستون ${toFaDigits(i + 1)}`}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function MappingStep({
  preview,
  onCancel,
  onAnalyzed,
}: {
  preview: ImportPreview;
  onCancel: () => void;
  onAnalyzed: (m: ColumnMapping, a: Analysis) => void;
}) {
  const [mapping, setMapping] = useState<ColumnMapping>(preview.mapping);
  const [busy, startTransition] = useTransition();
  const rows = preview.sample;
  const headers = useMemo(() => headersOf(rows, mapping.headerRow), [rows, mapping.headerRow]);
  const complete = mapping.date !== null && (mapping.amountMode === "single" ? mapping.amount !== null : mapping.debit !== null && mapping.credit !== null);
  const set = (patch: Partial<ColumnMapping>) => setMapping((m) => ({ ...m, ...patch }));

  function setHeaderRow(i: number) {
    setMapping((m) => ({ ...m, headerRow: i, date: null, time: null, description: null, balance: null, amount: null, debit: null, credit: null }));
  }

  function analyze() {
    startTransition(async () => {
      const res = await analyzeImportAction(preview.id, mapping);
      if (!res.ok) return void toast.error(res.error);
      if (res.data.rows.length === 0) return void toast.error("هیچ تراکنشی با این نگاشت پیدا نشد؛ ردیف عنوان و ستون‌ها را بررسی کنید.");
      onAnalyzed(mapping, res.data);
    });
  }

  function cancel() {
    startTransition(async () => {
      const res = await cancelImportAction(preview.id);
      if (!res.ok) toast.error(res.error);
      onCancel();
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          ۲. نگاشت ستون‌ها <span className="text-sm font-normal text-muted-foreground" dir="ltr">{preview.fileName}</span>
          {preview.mappingRemembered ? <Badge variant="secondary">نگاشت قبلی اعمال شد</Badge> : null}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label className="text-xs">ردیف عنوان ستون‌ها</Label>
            <Select dir="rtl" value={String(mapping.headerRow)} onValueChange={(v) => setHeaderRow(Number(v))}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {rows.slice(0, 30).map((r, i) => (
                  <SelectItem key={i} value={String(i)}>
                    {toFaDigits(i + 1)}: {r.filter(Boolean).slice(0, 4).join(" | ").slice(0, 50)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">نوع ستون مبلغ</Label>
            <Select dir="rtl" value={mapping.amountMode} onValueChange={(v) => set({ amountMode: v as ColumnMapping["amountMode"] })}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="split">دو ستون برداشت و واریز</SelectItem>
                <SelectItem value="single">یک ستون مبلغ علامت‌دار</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">واحد مبالغ صورت‌حساب</Label>
            <Select dir="rtl" value={mapping.unit} onValueChange={(v) => set({ unit: v as ColumnMapping["unit"] })}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="RIAL">ریال (تقسیم بر ۱۰)</SelectItem>
                <SelectItem value="TOMAN">تومان</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
          <ColumnSelect field="date" required value={mapping.date} headers={headers} onChange={(v) => set({ date: v })} />
          <ColumnSelect field="time" value={mapping.time} headers={headers} onChange={(v) => set({ time: v })} />
          <ColumnSelect field="description" value={mapping.description} headers={headers} onChange={(v) => set({ description: v })} />
          {mapping.amountMode === "single" ? (
            <ColumnSelect field="amount" required value={mapping.amount} headers={headers} onChange={(v) => set({ amount: v })} />
          ) : (
            <>
              <ColumnSelect field="debit" required value={mapping.debit} headers={headers} onChange={(v) => set({ debit: v })} />
              <ColumnSelect field="credit" required value={mapping.credit} headers={headers} onChange={(v) => set({ credit: v })} />
            </>
          )}
          <ColumnSelect field="balance" value={mapping.balance} headers={headers} onChange={(v) => set({ balance: v })} />
        </div>

        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full text-xs">
            <thead className="bg-muted">
              <tr>
                {headers.map((h, i) => (
                  <th key={i} className="whitespace-nowrap px-2 py-1.5 text-start font-medium">
                    {h || "—"}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.slice(mapping.headerRow + 1, mapping.headerRow + 6).map((r, i) => (
                <tr key={i} className="border-t">
                  {headers.map((_, j) => (
                    <td key={j} className="whitespace-nowrap px-2 py-1.5">
                      {toFaDigits(r[j] ?? "")}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap justify-between gap-2">
          <Button variant="ghost" onClick={cancel} disabled={busy}>
            <X className="size-4" /> لغو و حذف فایل
          </Button>
          <Button onClick={analyze} disabled={busy || !complete}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null} بررسی تراکنش‌ها
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------

type DraftDecision = { category?: Decision["category"]; essentialCategory: EssentialCategoryKey; baseline: string; source: string };

function toDecision(d: DraftDecision | undefined): Decision | null {
  if (!d?.category) return null;
  switch (d.category) {
    case "ESSENTIAL":
      return { category: "ESSENTIAL", essentialCategory: d.essentialCategory };
    case "FUN": {
      const b = d.baseline.trim() ? parseAmount(d.baseline) : null;
      return { category: "FUN", baseline: b === null ? null : Math.abs(b) };
    }
    case "INCOME":
      return { category: "INCOME", source: d.source.trim() || undefined };
    default:
      return { category: d.category };
  }
}

const ROW_ERROR_LABELS = { date: "تاریخ نامعتبر", amount: "مبلغ نامعتبر", both_directions: "هم برداشت و هم واریز" } as const;

function ReviewStep({
  importId,
  mapping,
  analysis,
  currency,
  onBack,
  onDone,
}: {
  importId: string;
  mapping: ColumnMapping;
  analysis: Analysis;
  currency: string;
  onBack: () => void;
  onDone: () => void;
}) {
  const [drafts, setDrafts] = useState<Record<string, DraftDecision>>({});
  // Rows whose automatic match the user undid; they move to the uncategorized list.
  const [undone, setUndone] = useState<ReadonlySet<string>>(new Set());
  const [summary, setSummary] = useState<PlanSummary | null>(null);
  const [busy, startTransition] = useTransition();

  const rows = analysis.rows.map((r) => (r.status === "matched" && undone.has(r.key) ? { ...r, status: "unmatched" as const } : r));
  const unmatched = rows.filter((r) => r.status === "unmatched");
  const matched = rows.filter((r) => r.status === "matched");
  const duplicates = rows.filter((r) => r.status === "duplicate");
  const unmatchKeys = [...undone];
  const decisions = Object.fromEntries(
    unmatched.map((r) => [r.key, toDecision(drafts[r.key])] as const).filter((e): e is [string, Decision] => e[1] !== null),
  );
  const remaining = unmatched.length - Object.keys(decisions).length;

  function setMatchUndone(key: string, value: boolean) {
    setUndone((s) => {
      const next = new Set(s);
      if (value) next.add(key);
      else next.delete(key);
      return next;
    });
  }

  const update = (key: string, patch: Partial<DraftDecision>) =>
    setDrafts((d) => {
      const base: DraftDecision = d[key] ?? { essentialCategory: "OTHER", baseline: "", source: "" };
      return { ...d, [key]: { ...base, ...patch } };
    });

  function setAll(direction: "DEBIT" | "CREDIT", category: Decision["category"]) {
    for (const r of unmatched) if (r.direction === direction && !drafts[r.key]?.category) update(r.key, { category });
  }

  function review() {
    startTransition(async () => {
      const res = await previewImportAction(importId, mapping, decisions, unmatchKeys);
      if (!res.ok) return void toast.error(res.error);
      setSummary(res.data);
    });
  }

  function commit() {
    if (!summary) return;
    startTransition(async () => {
      const res = await commitImportAction(importId, mapping, decisions, summary.plan.funCoins, unmatchKeys);
      if (!res.ok) {
        toast.error(res.error);
        const again = await previewImportAction(importId, mapping, decisions, unmatchKeys);
        if (again.ok) setSummary(again.data);
        return;
      }
      setSummary(null);
      toast.success(`${formatNumber(res.data.imported)} تراکنش ثبت شد.`, {
        description: `${formatNumber(res.data.duplicates)} ردیف تکراری رد شد${res.data.funCoins > 0 ? ` · بدهی/هزینهٔ سکه: ${formatCoins(res.data.funCoins)}` : ""}. فایل حذف شد.`,
      });
      onDone();
    });
  }

  const plan = summary?.plan;
  const sum = (xs: { amount: number }[]) => xs.reduce((s, x) => s + x.amount, 0);
  const balanceAfter = summary ? summary.balance - summary.plan.funCoins : 0;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">۳. دسته‌بندی</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2 text-sm">
          <Badge variant="secondary">کل: {formatNumber(analysis.rows.length)}</Badge>
          <Badge variant="secondary" className="gap-1 text-cat-work">
            <Link2 className="size-3" /> تطبیق‌یافته: {formatNumber(matched.length)}
          </Badge>
          <Badge variant="secondary" className="text-coin">
            نیازمند دسته‌بندی: {formatNumber(unmatched.length)}
          </Badge>
          <Badge variant="outline">قبلاً واردشده (رد می‌شود): {formatNumber(duplicates.length)}</Badge>
          {analysis.errors.length > 0 ? (
            <Badge variant="destructive">ردیف ناخوانا: {formatNumber(analysis.errors.length)}</Badge>
          ) : null}
        </CardContent>
      </Card>

      {analysis.errors.length > 0 ? (
        <Card>
          <CardContent className="py-4 text-sm">
            <p className="mb-2 flex items-center gap-2 font-medium text-destructive">
              <AlertTriangle className="size-4" /> این ردیف‌ها خوانده نشدند و وارد نمی‌شوند:
            </p>
            <p className="text-muted-foreground">
              {analysis.errors.map((e) => `ردیف ${toFaDigits(e.rowNumber)} (${ROW_ERROR_LABELS[e.reason]})`).join("، ")}
            </p>
          </CardContent>
        </Card>
      ) : null}

      {unmatched.length > 0 ? (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base">تراکنش‌های تطبیق‌نیافته</CardTitle>
            <div className="flex flex-wrap gap-1.5 text-xs">
              <Button size="sm" variant="outline" onClick={() => setAll("DEBIT", "ESSENTIAL")}>
                بقیهٔ برداشت‌ها: ضروری
              </Button>
              <Button size="sm" variant="outline" onClick={() => setAll("CREDIT", "TRANSFER")}>
                بقیهٔ واریزها: انتقال
              </Button>
            </div>
          </CardHeader>
          <CardContent className="px-0">
            <ul className="divide-y divide-border">
              {unmatched.map((r) => (
                <UnmatchedRow
                  key={r.key}
                  row={r}
                  draft={drafts[r.key]}
                  currency={currency}
                  onChange={(p) => update(r.key, p)}
                  onRestoreMatch={undone.has(r.key) ? () => setMatchUndone(r.key, false) : undefined}
                />
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      {matched.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">تطبیق خودکار با ثبت‌های قبلی (مبلغ برابر، تاریخ ±۱ روز)</CardTitle>
          </CardHeader>
          <CardContent className="px-0">
            <ul className="divide-y divide-border">
              {matched.map((r) => (
                <li key={r.key} className="flex flex-wrap items-center justify-between gap-2 px-6 py-2.5 text-sm">
                  <RowInfo row={r} currency={currency} />
                  <span className="flex items-center gap-2 text-xs text-cat-work">
                    <CheckCircle2 className="size-3.5" /> {MONEY_KIND_LABELS[r.match!.kind as keyof typeof MONEY_KIND_LABELS]}: {r.match!.title ?? "—"} ·{" "}
                    {formatJalaliDay(r.match!.date, "d MMMM")}
                    <Button size="sm" variant="ghost" className="h-7 px-2 text-xs text-muted-foreground" onClick={() => setMatchUndone(r.key, true)} disabled={busy}>
                      <Unlink className="size-3.5" /> لغو تطبیق
                    </Button>
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" onClick={onBack} disabled={busy}>
          بازگشت به نگاشت
        </Button>
        <div className="flex items-center gap-3">
          {remaining > 0 ? <span className="text-xs text-muted-foreground">{formatNumber(remaining)} ردیف بدون دسته</span> : null}
          <Button onClick={review} disabled={busy || remaining > 0}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null} بررسی نهایی و ثبت
          </Button>
        </div>
      </div>

      <Dialog open={summary !== null} onOpenChange={(o) => (o ? null : setSummary(null))}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>تأیید ثبت صورت‌حساب</DialogTitle>
            <DialogDescription>
              {formatNumber(summary?.counts.total ?? 0)} ردیف: {formatNumber(summary?.counts.matched ?? 0)} تطبیق‌یافته،{" "}
              {formatNumber(summary?.counts.unmatched ?? 0)} دسته‌بندی‌شده، {formatNumber(summary?.counts.duplicate ?? 0)} تکراری (رد می‌شود).
            </DialogDescription>
          </DialogHeader>
          {plan ? (
            <div className="space-y-2 rounded-xl bg-muted p-3 text-sm">
              {plan.incomes.length > 0 ? (
                <SummaryRow label={`درآمد (${formatNumber(plan.incomes.length)})`}>
                  {formatMoney(sum(plan.incomes), currency)} — حساب خرج {formatMoney(plan.incomes.reduce((s, i) => s + i.spending, 0), currency)}
                </SummaryRow>
              ) : null}
              {plan.essential.length > 0 ? (
                <SummaryRow label={`ضروری (${formatNumber(plan.essential.length)})`}>{formatMoney(sum(plan.essential), currency)}</SummaryRow>
              ) : null}
              {plan.investments.length > 0 ? (
                <SummaryRow label={`سرمایه‌گذاری (${formatNumber(plan.investments.length)})`}>{formatMoney(sum(plan.investments), currency)}</SummaryRow>
              ) : null}
              {plan.transfers.length > 0 ? (
                <SummaryRow label={`انتقال، نادیده (${formatNumber(plan.transfers.length)})`}>{formatMoney(sum(plan.transfers), currency)}</SummaryRow>
              ) : null}
              {plan.fun.length > 0 ? (
                <>
                  <SummaryRow label={`تفریحی (${formatNumber(plan.fun.length)})`}>{formatMoney(sum(plan.fun), currency)}</SummaryRow>
                  <SummaryRow label="مبلغ مرجع">{formatMoney(plan.reference.amount, currency)}</SummaryRow>
                  <SummaryRow label="هزینهٔ سکه">
                    <b className="text-coin">{formatCoins(plan.funCoins)} سکه</b>
                  </SummaryRow>
                  <SummaryRow label="موجودی سکه پس از ثبت">
                    <CoinAmount value={balanceAfter} />
                  </SummaryRow>
                </>
              ) : null}
            </div>
          ) : null}
          {plan?.noReference ? (
            <p className="text-sm text-destructive">مبلغ مرجع صفر است؛ قیمت‌گذاری سکهٔ خریدهای تفریحی ممکن نیست.</p>
          ) : summary && plan && plan.fun.length > 0 && balanceAfter < 0 ? (
            <p className="flex items-start gap-2 text-sm text-destructive">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" /> با این ثبت {formatCoins(-balanceAfter)} سکه بدهکار می‌شوید.
            </p>
          ) : null}
          <DialogFooter className="gap-2">
            <Button
              variant={summary && plan && plan.fun.length > 0 && balanceAfter < 0 ? "destructive" : "default"}
              onClick={commit}
              disabled={busy || !plan || plan.noReference}
            >
              {busy ? <Loader2 className="size-4 animate-spin" /> : null} تأیید و ثبت
            </Button>
            <Button variant="secondary" onClick={() => setSummary(null)}>
              بازگشت
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function SummaryRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className="tabular text-end">{children}</span>
    </div>
  );
}

function RowInfo({ row, currency }: { row: AnalyzedRow; currency: string }) {
  const debit = row.direction === "DEBIT";
  return (
    <div className="min-w-0 space-y-0.5">
      <p className="flex items-center gap-1.5 font-medium">
        {debit ? <ArrowUpRight className="size-4 text-cat-waste" /> : <ArrowDownLeft className="size-4 text-cat-work" />}
        <span className={cn("tabular", debit ? undefined : "text-cat-work")}>
          {debit ? "−" : "+"}
          {formatMoney(row.amount, currency)}
        </span>
      </p>
      <p className="truncate text-xs text-muted-foreground">
        {formatJalaliDay(row.date, "d MMMM yyyy")}
        {row.time ? ` · ${toFaDigits(row.time)}` : ""}
        {row.description ? ` · ${toFaDigits(row.description)}` : ""}
      </p>
    </div>
  );
}

function UnmatchedRow({
  row,
  draft,
  currency,
  onChange,
  onRestoreMatch,
}: {
  row: AnalyzedRow;
  draft: DraftDecision | undefined;
  currency: string;
  onChange: (p: Partial<DraftDecision>) => void;
  /** Set for rows whose automatic match was undone. */
  onRestoreMatch?: () => void;
}) {
  const options = row.direction === "DEBIT" ? DEBIT_CATEGORIES : CREDIT_CATEGORIES;
  const category = draft?.category;
  return (
    <li className="grid gap-3 px-6 py-3 text-sm md:grid-cols-[1fr_auto] md:items-center">
      <div className="min-w-0 space-y-1">
        <RowInfo row={row} currency={currency} />
        {onRestoreMatch && row.match ? (
          <p className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
            تطبیق لغوشده با «{row.match.title ?? "—"}»
            <Button size="sm" variant="ghost" className="h-6 px-1.5 text-xs" onClick={onRestoreMatch}>
              <Undo2 className="size-3.5" /> بازگرداندن تطبیق
            </Button>
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Select dir="rtl" value={category ?? ""} onValueChange={(v) => onChange({ category: v as Decision["category"] })}>
          <SelectTrigger className="w-48" aria-invalid={!category}>
            <SelectValue placeholder="انتخاب دسته…" />
          </SelectTrigger>
          <SelectContent>
            {options.map((c) => (
              <SelectItem key={c} value={c}>
                {BANK_CATEGORY_LABELS[c]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {category === "ESSENTIAL" ? (
          <Select dir="rtl" value={draft?.essentialCategory ?? "OTHER"} onValueChange={(v) => onChange({ essentialCategory: v as EssentialCategoryKey })}>
            <SelectTrigger className="w-32">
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
        ) : null}
        {category === "FUN" ? (
          <Input
            className="w-36"
            dir="ltr"
            inputMode="decimal"
            placeholder="مبلغ پایه (اختیاری)"
            value={draft?.baseline ?? ""}
            onChange={(e) => onChange({ baseline: e.target.value })}
            aria-label="مبلغ پایه"
          />
        ) : null}
        {category === "INCOME" ? (
          <Input className="w-40" placeholder="منبع درآمد" value={draft?.source ?? ""} maxLength={120} onChange={(e) => onChange({ source: e.target.value })} aria-label="منبع درآمد" />
        ) : null}
      </div>
    </li>
  );
}
