import { ComingSoon } from "@/components/coming-soon";
import { requireSession } from "@/server/auth/session";

export const metadata = { title: "پول" };

export default async function Page() {
  await requireSession();
  return <ComingSoon title="پول" milestone={4} description="درآمد، هزینه‌های ضروری، خریدهای تفریحی، حساب خرج، سرمایه‌گذاری و ارزش هر سکه." />;
}
