"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

/** Error state for every app page: the shell (navigation) stays usable. */
export default function AppError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error("[ui] Page failed to render", error);
  }, [error]);
  const digest = error instanceof Error && "digest" in error ? String((error as Error & { digest?: string }).digest ?? "") : "";

  return (
    <Card className="border-destructive/40 animate-in fade-in-0 duration-300" role="alert">
      <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
        <div className="rounded-2xl bg-destructive/10 p-4">
          <AlertTriangle className="size-8 text-destructive" aria-hidden="true" />
        </div>
        <h1 className="text-lg font-bold">نمایش این صفحه ممکن نشد</h1>
        <p className="max-w-md text-sm text-muted-foreground">
          خطایی پیش آمد. داده‌های شما سالم است؛ دوباره تلاش کنید. اگر تکرار شد، گزارش‌های سرور را با شناسهٔ زیر بررسی کنید.
        </p>
        {digest ? (
          <code className="rounded bg-muted px-2 py-1 text-xs text-muted-foreground" dir="ltr">
            {digest}
          </code>
        ) : null}
        <div className="mt-2 flex gap-2">
          <Button onClick={() => retry()}>
            <RotateCcw className="size-4" aria-hidden="true" />
            تلاش دوباره
          </Button>
          <Button asChild variant="outline">
            <Link href="/">داشبورد</Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
