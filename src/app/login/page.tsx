import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSession } from "@/server/auth/session";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "ورود" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  if (await getSession()) redirect("/");
  const { next } = await searchParams;
  return (
    <main className="relative flex min-h-dvh items-center justify-center overflow-hidden px-4">
      <div className="coin-glow pointer-events-none absolute inset-x-0 top-0 h-[60vh] opacity-60" />
      <LoginForm next={typeof next === "string" ? next : undefined} />
    </main>
  );
}
