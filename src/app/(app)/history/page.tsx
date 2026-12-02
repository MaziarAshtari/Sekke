import Link from "next/link";
import type { Metadata } from "next";
import { ChevronLeft, ChevronRight, Coins, History, ShieldCheck } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";
import { getDb } from "@/lib/db";
import { formatCoins, formatNumber } from "@/lib/format";
import { formatJalali } from "@/lib/time";
import { AUDIT_ACTION_LABELS, ENTITY_LABELS, LEDGER_REASON_LABELS } from "@/lib/labels";
import { foldLeisureAudits } from "@/lib/rules/ledger-groups";
import { LedgerGroupList } from "@/components/ledger-groups";
import { listLedgerGroups } from "@/server/ledger";
import { requireSession } from "@/server/auth/session";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "تاریخچه" };

const PAGE_SIZE = 30;

type Search = { tab?: string; page?: string; entity?: string };

function href(params: Search) {
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v) as [string, string][]);
  const s = qs.toString();
  return s ? `/history?${s}` : "/history";
}

export default async function HistoryPage({ searchParams }: PageProps<"/history">) {
  await requireSession();
  const sp = (await searchParams) as Search;
  const tab = sp.tab === "ledger" ? "ledger" : "audit";
  const page = Math.max(1, Number.parseInt(sp.page ?? "1", 10) || 1);

  return (
    <div className="space-y-6">
      <PageHeader title="تاریخچه" description="همهٔ تغییرات در یک دفتر فقط‌افزودنی ثبت می‌شوند و قابل ویرایش یا حذف نیستند.">
        <Badge variant="secondary" className="gap-1">
          <ShieldCheck className="size-3.5" /> محافظت‌شده در پایگاه‌داده
        </Badge>
      </PageHeader>

      <div className="inline-flex rounded-xl bg-muted p-1">
        {[
          { key: "audit", label: "رویدادها" },
          { key: "ledger", label: "دفتر سکه" },
        ].map((t) => (
          <Link
            key={t.key}
            href={href({ tab: t.key === "audit" ? undefined : t.key })}
            aria-current={tab === t.key ? "page" : undefined}
            className={cn(
              "rounded-lg px-4 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              tab === t.key ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
          </Link>
        ))}
      </div>

      {tab === "audit" ? <AuditList page={page} entity={sp.entity} /> : <LedgerList page={page} />}
    </div>
  );
}

async function AuditList({ page, entity }: { page: number; entity?: string }) {
  const db = getDb();
  const where = entity ? { entityType: entity } : {};
  const [rows, total, entities] = await Promise.all([
    db.auditLog.findMany({ where, orderBy: { id: "desc" }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
    db.auditLog.count({ where }),
    db.auditLog.findMany({ distinct: ["entityType"], select: { entityType: true } }),
  ]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <FilterChip active={!entity} href={href({})} label="همه" />
        {entities.map((e) => (
          <FilterChip
            key={e.entityType}
            active={entity === e.entityType}
            href={href({ entity: e.entityType })}
            label={ENTITY_LABELS[e.entityType] ?? e.entityType}
          />
        ))}
      </div>
      <Card>
        <CardContent className="p-0">
          {rows.length === 0 ? (
            <EmptyState icon={History} title="رویدادی یافت نشد." description={entity ? "فیلتر «همه» را امتحان کنید." : undefined} />
          ) : (
            <ul className="divide-y divide-border">
              {foldLeisureAudits(rows).map((item) => {
                if (item.kind === "single") {
                  const r = item.row;
                  return (
                    <li key={r.id.toString()} className="px-4 py-3 md:px-6">
                      <AuditRow row={r} />
                    </li>
                  );
                }
                const first = item.rows[item.rows.length - 1];
                const last = item.rows[0];
                return (
                  <li key={`leisure-${last.id.toString()}`} className="px-4 py-3 md:px-6">
                    <details className="group">
                      <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <ActionBadge action="CREATE" />
                          <span className="font-medium">{ENTITY_LABELS.LedgerEntry}</span>
                          <span className="text-sm text-muted-foreground">
                            {LEDGER_REASON_LABELS.LEISURE} · {formatNumber(item.rows.length)} ثبت ·{" "}
                            <span className="tabular font-semibold text-cat-waste" dir="ltr">
                              −{formatCoins(Math.abs(item.total))}
                            </span>
                          </span>
                          <span className="inline-block text-xs text-muted-foreground transition-transform group-open:rotate-90">‹</span>
                        </div>
                        <time className="text-xs text-muted-foreground">
                          {formatJalali(first.at, "d MMMM yyyy، HH:mm")}–{formatJalali(last.at, "HH:mm")}
                        </time>
                      </summary>
                      <ul className="mt-2 divide-y divide-border/60 rounded-lg bg-muted/40 px-3">
                        {item.rows.map((r) => (
                          <li key={r.id.toString()} className="py-2">
                            <AuditRow row={r} />
                          </li>
                        ))}
                      </ul>
                    </details>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
      <Pager page={page} total={total} make={(p) => href({ entity, page: String(p) })} />
    </div>
  );
}

type AuditRowData = Awaited<ReturnType<ReturnType<typeof getDb>["auditLog"]["findFirstOrThrow"]>>;

function AuditRow({ row: r }: { row: AuditRowData }) {
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ActionBadge action={r.action} />
          <span className="font-medium">{ENTITY_LABELS[r.entityType] ?? r.entityType}</span>
          {r.entityId ? (
            <span className="font-mono text-xs text-muted-foreground" dir="ltr">
              #{r.entityId.slice(0, 8)}
            </span>
          ) : null}
        </div>
        <time className="text-xs text-muted-foreground">{formatJalali(r.at, "d MMMM yyyy، HH:mm:ss")}</time>
      </div>
      <Changes before={r.before} after={r.after} meta={r.meta} />
    </>
  );
}

async function LedgerList({ page }: { page: number }) {
  const { groups, total } = await listLedgerGroups(page, PAGE_SIZE);
  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="p-0">
          {groups.length === 0 ? (
            <EmptyState icon={Coins} title="دفتر سکه هنوز خالی است." description="با اولین جلسهٔ تمرکز کامل، سکه‌ها اینجا ثبت می‌شوند." />
          ) : (
            <LedgerGroupList groups={groups} />
          )}
        </CardContent>
      </Card>
      <Pager page={page} total={total} make={(p) => href({ tab: "ledger", page: String(p) })} />
    </div>
  );
}

function FilterChip({ active, href, label }: { active: boolean; href: string; label: string }) {
  return (
    <Link
      href={href}
      className={cn(
        "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
        active ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:text-foreground",
      )}
    >
      {label}
    </Link>
  );
}

function ActionBadge({ action }: { action: string }) {
  const tone =
    action === "CREATE"
      ? "bg-cat-work/15 text-cat-work"
      : action === "DELETE"
        ? "bg-cat-waste/15 text-cat-waste"
        : action === "UPDATE" || action === "SETTINGS_SCHEDULED"
          ? "bg-cat-break/15 text-cat-break"
          : "bg-muted text-muted-foreground";
  return <span className={cn("rounded-md px-2 py-0.5 text-xs font-semibold", tone)}>{AUDIT_ACTION_LABELS[action] ?? action}</span>;
}

type Json = unknown;

function isRecord(v: Json): v is Record<string, Json> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function show(v: Json): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "string") return v;
  return JSON.stringify(v);
}

const HIDDEN_KEYS = new Set(["passwordHash", "updatedAt"]);

/** Field-level diff for updates; compact field list for creates/deletes. */
function Changes({ before, after, meta }: { before: Json; after: Json; meta: Json }) {
  const b = isRecord(before) ? before : {};
  const a = isRecord(after) ? after : {};
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])].filter(
    (k) => !HIDDEN_KEYS.has(k) && JSON.stringify(b[k]) !== JSON.stringify(a[k]),
  );
  if (keys.length === 0 && !isRecord(meta)) return null;
  return (
    <details className="group mt-2">
      <summary className="cursor-pointer list-none text-xs text-muted-foreground hover:text-foreground">
        {keys.length ? `${formatNumber(keys.length)} فیلد` : "جزئیات"}
        <span className="ms-1 inline-block transition-transform group-open:rotate-90">‹</span>
      </summary>
      <div className="mt-2 overflow-x-auto rounded-lg bg-muted/50 p-3 font-mono text-xs" dir="ltr">
        {keys.map((k) => (
          <div key={k} className="flex gap-2 py-0.5">
            <span className="shrink-0 text-muted-foreground">{k}:</span>
            {k in b ? <span className="text-cat-waste line-through">{show(b[k])}</span> : null}
            {k in b && k in a ? <span className="text-muted-foreground">→</span> : null}
            {k in a ? <span className="text-cat-work">{show(a[k])}</span> : null}
          </div>
        ))}
        {isRecord(meta) ? <div className="pt-1 text-muted-foreground">meta: {JSON.stringify(meta)}</div> : null}
      </div>
    </details>
  );
}

function Pager({ page, total, make }: { page: number; total: number; make: (p: number) => string }) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (pages <= 1) return null;
  return (
    <div className="flex items-center justify-center gap-3 text-sm">
      <Button variant="outline" size="sm" asChild disabled={page <= 1}>
        <Link href={make(Math.max(1, page - 1))} aria-disabled={page <= 1}>
          <ChevronRight className="size-4" /> قبلی
        </Link>
      </Button>
      <span className="text-muted-foreground">
        صفحهٔ {formatNumber(page)} از {formatNumber(pages)}
      </span>
      <Button variant="outline" size="sm" asChild disabled={page >= pages}>
        <Link href={make(Math.min(pages, page + 1))} aria-disabled={page >= pages}>
          بعدی <ChevronLeft className="size-4" />
        </Link>
      </Button>
    </div>
  );
}
