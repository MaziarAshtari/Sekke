import { ComingSoon } from "@/components/coming-soon";
import { requireSession } from "@/server/auth/session";

export const metadata = { title: "تطبیق بانک" };

export default async function Page() {
  await requireSession();
  return <ComingSoon title="تطبیق بانک" milestone={4} description="بارگذاری صورت‌حساب اکسل بلو بانک، نگاشت ستون‌ها و دسته‌بندی برداشت‌های تطبیق‌نیافته." />;
}
