"use client";

import { useActionState, useEffect } from "react";
import { toast } from "sonner";
import { Loader2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SETTINGS_GROUPS } from "@/lib/settings/fields";
import type { Settings } from "@/lib/settings/schema";
import { formatJalaliDay } from "@/lib/time";
import { toFaDigits } from "@/lib/format";
import { cn } from "@/lib/utils";
import { saveSettingsAction, type SettingsFormState } from "./actions";

export function SettingsForm({ values, current }: { values: Settings; current: Settings }) {
  const [state, formAction, pending] = useActionState<SettingsFormState, FormData>(saveSettingsAction, { status: "idle" });

  useEffect(() => {
    if (state.status === "saved" && state.effectiveFrom) {
      toast.success("تنظیمات ذخیره شد", { description: `از ${formatJalaliDay(state.effectiveFrom, "EEEE d MMMM")} اعمال می‌شود.` });
    } else if (state.status === "error" && state.message) {
      toast.error(state.message);
    }
  }, [state]);

  return (
    <form action={formAction} className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        {SETTINGS_GROUPS.map((group) => (
          <Card key={group.title}>
            <CardHeader>
              <CardTitle className="text-base">{group.title}</CardTitle>
              {group.description ? <CardDescription>{group.description}</CardDescription> : null}
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              {group.fields.map((f) => {
                const error = state.fieldErrors?.[f.key];
                const changed = values[f.key] !== current[f.key];
                return (
                  <div key={f.key} className="space-y-1.5">
                    <Label htmlFor={f.key} className="flex items-center gap-1.5">
                      {f.label}
                      {changed ? <span className="size-1.5 rounded-full bg-primary" title="تغییر زمان‌بندی‌شده" /> : null}
                    </Label>
                    <div className="relative">
                      <Input
                        id={f.key}
                        name={f.key}
                        type={f.kind === "time" ? "time" : f.kind === "text" ? "text" : "number"}
                        inputMode={f.kind === "int" ? "numeric" : f.kind === "number" ? "decimal" : undefined}
                        step={f.kind === "int" ? 1 : f.step}
                        min={f.kind === "int" || f.kind === "number" ? 0 : undefined}
                        defaultValue={String(values[f.key])}
                        dir={f.kind === "text" ? "rtl" : "ltr"}
                        required
                        aria-invalid={error ? true : undefined}
                        className={cn("h-10", f.kind !== "text" && "text-right", f.unit && "pl-16")}
                      />
                      {f.unit ? (
                        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                          {f.unit}
                        </span>
                      ) : null}
                    </div>
                    {error ? (
                      <p className="text-xs text-destructive">{error}</p>
                    ) : changed ? (
                      <p className="text-xs text-muted-foreground">امروز: {toFaDigits(String(current[f.key]))}</p>
                    ) : f.hint ? (
                      <p className="text-xs text-muted-foreground">{f.hint}</p>
                    ) : null}
                  </div>
                );
              })}
            </CardContent>
          </Card>
        ))}
      </div>
      <div className="sticky bottom-20 z-10 flex justify-end md:bottom-4">
        <Button type="submit" size="lg" className="font-bold shadow-lg" disabled={pending}>
          {pending ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
          ذخیره برای روز بعد
        </Button>
      </div>
    </form>
  );
}
