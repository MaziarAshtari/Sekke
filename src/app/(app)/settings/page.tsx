import type { Metadata } from "next";
import { CalendarClock } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { PageHeader } from "@/components/page-header";
import { addDays, dayKeyOf, formatJalaliDay } from "@/lib/time";
import { requireSession } from "@/server/auth/session";
import { getPendingSettings, getSettings } from "@/server/settings";
import { SettingsForm } from "./settings-form";
import { PushSettings } from "@/components/settings/push-settings";
import { pushConfig } from "@/lib/env";

export const metadata: Metadata = { title: "تنظیمات" };

export default async function SettingsPage() {
  await requireSession();
  const [current, pending] = await Promise.all([getSettings(), getPendingSettings()]);
  const tomorrow = addDays(dayKeyOf(), 1);

  return (
    <div className="space-y-6">
      <PageHeader
        title="تنظیمات"
        description={`تغییرات از ابتدای روز بعد (${formatJalaliDay(tomorrow, "EEEE d MMMM")}) اعمال و در تاریخچه ثبت می‌شوند.`}
      />
      {pending ? (
        <Alert>
          <CalendarClock className="size-4" />
          <AlertTitle>تغییرات زمان‌بندی‌شده</AlertTitle>
          <AlertDescription>
            مقادیر زیر از {formatJalaliDay(pending.effectiveFrom, "EEEE d MMMM")} اعمال می‌شوند. قوانین امروز تغییری نمی‌کنند.
          </AlertDescription>
        </Alert>
      ) : null}
      <PushSettings publicKey={pushConfig()?.publicKey ?? null} />
      <SettingsForm values={pending?.values ?? current} current={current} />
    </div>
  );
}
