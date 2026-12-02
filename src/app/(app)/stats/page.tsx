import { ComingSoon } from "@/components/coming-soon";
import { requireSession } from "@/server/auth/session";

export const metadata = { title: "آمار" };

export default async function Page() {
  await requireSession();
  return <ComingSoon title="آمار" milestone={5} description="نمودار ساعت‌ها به تفکیک دسته، نقشهٔ حرارتی سالانه، روند سکه، خواب و بیداری و کارهای برتر." />;
}
