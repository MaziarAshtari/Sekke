import { requireSession, csrfTokenFor } from "@/server/auth/session";
import { BottomNav, MobileTopBar, Sidebar } from "@/components/shell/nav";
import { TimerWatcher } from "@/components/timer/timer-watcher";
import { getActiveTimerDTO, requestTime } from "@/server/day";
import { getSettings } from "@/server/settings";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const session = await requireSession();
  const [active, settings] = await Promise.all([getActiveTimerDTO(), getSettings()]);
  return (
    <div className="flex min-h-dvh">
      {/* Read by the client fetch helper for API route CSRF protection. */}
      <meta name="csrf-token" content={csrfTokenFor(session.id)} />
      <TimerWatcher active={active} serverNow={requestTime()} breakMaxMinutes={settings.breakMaxMinutes} />
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <MobileTopBar />
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-28 pt-5 md:px-8 md:pb-10 md:pt-8">{children}</main>
      </div>
      <BottomNav />
    </div>
  );
}
