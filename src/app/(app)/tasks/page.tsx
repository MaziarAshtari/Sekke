import { ComingSoon } from "@/components/coming-soon";
import { requireSession } from "@/server/auth/session";

export const metadata = { title: "کارها" };

export default async function Page() {
  await requireSession();
  return <ComingSoon title="کارها" milestone={3} description="فهرست کارها با تخمین زمان، زمان صرف‌شده، نوار پیشرفت و پاداش تکمیل." />;
}
