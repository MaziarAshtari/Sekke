import "server-only";
import { getDb } from "@/lib/db";
import { evaluateLoginRateLimit, LOGIN_WINDOW_MINUTES } from "@/lib/auth/shared";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import { createSession } from "@/server/auth/session";
import { writeAudit } from "@/server/audit";

export type LoginResult = { ok: true } | { ok: false; reason: "invalid" | "rate_limited" | "not_configured"; retryAfterSeconds?: number };

/**
 * Ensure the single user row exists. On first run the password comes from INITIAL_PASSWORD;
 * afterwards the env var is ignored (use `npm run set-password` to change it).
 */
export async function ensureUser() {
  const db = getDb();
  const existing = await db.appUser.findUnique({ where: { id: 1 } });
  if (existing) return existing;
  const initial = process.env.INITIAL_PASSWORD;
  if (!initial) return null;
  const user = await db.appUser.create({ data: { id: 1, passwordHash: await hashPassword(initial) } });
  await writeAudit(db, { action: "CREATE", entityType: "AppUser", entityId: 1, meta: { source: "INITIAL_PASSWORD" } });
  console.info("[auth] Created user from INITIAL_PASSWORD");
  return user;
}

export async function attemptLogin(password: string, meta: { ip: string; userAgent?: string }): Promise<LoginResult> {
  const db = getDb();
  const since = new Date(Date.now() - LOGIN_WINDOW_MINUTES * 60_000);
  const [ipFailures, globalFailures, oldestIpFailure] = await Promise.all([
    db.loginAttempt.count({ where: { ip: meta.ip, success: false, createdAt: { gte: since } } }),
    db.loginAttempt.count({ where: { success: false, createdAt: { gte: since } } }),
    db.loginAttempt.findFirst({
      where: { ip: meta.ip, success: false, createdAt: { gte: since } },
      orderBy: { createdAt: "asc" },
    }),
  ]);
  const decision = evaluateLoginRateLimit({
    ipFailures,
    globalFailures,
    oldestRelevantFailureAt: oldestIpFailure?.createdAt,
  });
  if (!decision.allowed) {
    console.warn(`[auth] Login rate-limited for ip=${meta.ip}`);
    return { ok: false, reason: "rate_limited", retryAfterSeconds: decision.retryAfterSeconds };
  }

  const user = await ensureUser();
  if (!user) {
    console.error("[auth] No user exists and INITIAL_PASSWORD is not set");
    return { ok: false, reason: "not_configured" };
  }

  const valid = await verifyPassword(user.passwordHash, password);
  await db.loginAttempt.create({ data: { ip: meta.ip, success: valid } });
  if (!valid) {
    console.warn(`[auth] Failed login from ip=${meta.ip}`);
    return { ok: false, reason: "invalid" };
  }

  await createSession(meta);
  await writeAudit(db, { action: "LOGIN", entityType: "Session", meta: { ip: meta.ip } });
  // Opportunistic cleanup of old rows.
  await Promise.all([
    db.session.deleteMany({ where: { expiresAt: { lt: new Date() } } }),
    db.loginAttempt.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 30 * 24 * 3600_000) } } }),
  ]);
  return { ok: true };
}
