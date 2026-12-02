import Link from "next/link";
import { Compass } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CoinIcon } from "@/components/coin-icon";

export const metadata = { title: "پیدا نشد" };

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center animate-in fade-in-0 duration-300">
      <CoinIcon className="size-16" />
      <h1 className="flex items-center gap-2 text-xl font-extrabold">
        <Compass className="size-5 text-muted-foreground" aria-hidden="true" />
        این صفحه وجود ندارد
      </h1>
      <p className="max-w-sm text-sm text-muted-foreground">نشانی را بررسی کنید یا به داشبورد برگردید.</p>
      <Button asChild>
        <Link href="/">بازگشت به داشبورد</Link>
      </Button>
    </main>
  );
}
