import { ComingSoon } from "@/components/coming-soon";
import { requireSession } from "@/server/auth/session";

export const metadata = { title: "تایمر" };

export default async function Page() {
  await requireSession();
  return <ComingSoon title="تایمر" milestone={2} description="تایمر تمرکز با شمارش معکوس دایره‌ای، استراحت خودکار و خلاصهٔ پایان جلسه." />;
}
