import { requireSession, csrfTokenFor } from "@/server/auth/session";
import { BottomNav, MobileTopBar, Sidebar } from "@/components/shell/nav";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const session = await requireSession();
  return (
    <div className="flex min-h-dvh">
      {/* Read by the client fetch helper for API route CSRF protection. */}
      <meta name="csrf-token" content={csrfTokenFor(session.id)} />
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <MobileTopBar />
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-28 pt-5 md:px-8 md:pb-10 md:pt-8">{children}</main>
      </div>
      <BottomNav />
    </div>
  );
}
