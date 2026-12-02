import type { Metadata } from "next";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/page-header";
import { ReconcileWizard } from "@/components/reconcile/wizard";
import { formatNumber } from "@/lib/format";
import { formatJalali } from "@/lib/time";
import { requireSession } from "@/server/auth/session";
import { getSettings } from "@/server/settings";
import { getPendingImport, listImports } from "@/server/reconcile";

export const metadata: Metadata = { title: "تطبیق بانک" };

export default async function ReconcilePage() {
  await requireSession();
  const [pending, history, settings] = await Promise.all([getPendingImport(), listImports(), getSettings()]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="تطبیق بانک"
        description="صورت‌حساب اکسل بلو بانک را بارگذاری کنید؛ برداشت‌ها و واریزها با ثبت‌های شما تطبیق داده می‌شوند و بقیه را دسته‌بندی می‌کنید."
      />
      <ReconcileWizard pending={pending ? { id: pending.id, fileName: pending.fileName } : null} currency={settings.currencyLabel} />

      {history.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">بارگذاری‌های قبلی</CardTitle>
          </CardHeader>
          <CardContent className="px-0">
            <ul className="divide-y divide-border text-sm">
              {history.map((h) => (
                <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 px-6 py-2.5">
                  <span dir="ltr" className="truncate">
                    {h.fileName}
                  </span>
                  <span className="flex items-center gap-2 text-xs text-muted-foreground">
                    {formatJalali(h.createdAt, "d MMMM yyyy HH:mm")}
                    {h.status === "COMPLETED" ? (
                      <Badge variant="secondary">
                        {formatNumber(h.importedCount ?? 0)} ثبت · {formatNumber(h.duplicateCount ?? 0)} تکراری
                      </Badge>
                    ) : (
                      <Badge variant="outline">لغوشده</Badge>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
