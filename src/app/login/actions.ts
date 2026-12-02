"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { clientIpFrom } from "@/lib/auth/shared";
import { attemptLogin } from "@/server/auth/login";
import { destroySession, getSession } from "@/server/auth/session";
import { writeAudit } from "@/server/audit";
import { getDb } from "@/lib/db";
import { env } from "@/lib/env";

export type LoginState = { error?: string };

const loginSchema = z.object({
  password: z.string().min(1).max(256),
  next: z.string().optional(),
});

/** Only allow same-site relative redirects after login. */
function safeNext(next?: string): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/";
  return next;
}

export async function loginAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = loginSchema.safeParse({
    password: formData.get("password"),
    next: formData.get("next") ?? undefined,
  });
  if (!parsed.success) return { error: "رمز عبور را وارد کنید." };

  const h = await headers();
  const result = await attemptLogin(parsed.data.password, {
    ip: clientIpFrom(h, env().PROXY_SECRET),
    userAgent: h.get("user-agent") ?? undefined,
  });

  if (!result.ok) {
    if (result.reason === "rate_limited") {
      const minutes = Math.ceil((result.retryAfterSeconds ?? 60) / 60);
      return { error: `تلاش‌های ناموفق زیاد بود. ${minutes.toLocaleString("fa-IR")} دقیقهٔ دیگر دوباره امتحان کنید.` };
    }
    if (result.reason === "not_configured") {
      return { error: "رمز اولیه تنظیم نشده است (INITIAL_PASSWORD)." };
    }
    return { error: "رمز عبور نادرست است." };
  }
  redirect(safeNext(parsed.data.next));
}

export async function logoutAction() {
  const session = await getSession();
  if (session) {
    await writeAudit(getDb(), { action: "LOGOUT", entityType: "Session" });
  }
  await destroySession();
  redirect("/login");
}
