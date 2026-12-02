import { ComingSoon } from "@/components/coming-soon";
import { requireSession } from "@/server/auth/session";

export const metadata = { title: "تنظیمات" };

export default async function Page() {
  await requireSession();
  return (
    <ComingSoon
      title="تنظیمات"
      milestone={2}
      description="ویرایش همهٔ قوانین سکه. تغییرات از روز بعد اعمال و در تاریخچه ثبت می‌شوند (زیرساخت نسخه‌بندی تنظیمات آماده است)."
    />
  );
}
