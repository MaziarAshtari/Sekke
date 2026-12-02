import "server-only";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "@/lib/db";
import { cookieSecure, env } from "@/lib/env";
import { SESSION_COOKIE_INSECURE, SESSION_COOKIE_SECURE } from "@/lib/auth/shared";

const SLIDING_REFRESH_MS = 60 * 60 * 1000;

export function sessionCookieName(): string {
  return cookieSecure() ? SESSION_COOKIE_SECURE : SESSION_COOKIE_INSECURE;
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function ttlMs(): number {
  return env().SESSION_TTL_DAYS * 24 * 60 * 60 * 1000;
}

export async function createSession(meta: { ip?: string; userAgent?: string }) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + ttlMs());
  await getDb().session.create({
    data: { id: hashToken(token), expiresAt, ip: meta.ip, userAgent: meta.userAgent?.slice(0, 300) },
  });
  const jar = await cookies();
  jar.set(sessionCookieName(), token, {
    httpOnly: true,
    secure: cookieSecure(),
    sameSite: "strict",
    path: "/",
    expires: expiresAt,
  });
}

export type SessionInfo = { id: string; expiresAt: Date };

/** Validate the session cookie against the DB. Memoized per request. */
export const getSession = cache(async (): Promise<SessionInfo | null> => {
  const jar = await cookies();
  const token = jar.get(sessionCookieName())?.value;
  if (!token) return null;
  const id = hashToken(token);
  const db = getDb();
  const session = await db.session.findUnique({ where: { id } });
  if (!session) return null;
  const now = Date.now();
  if (session.expiresAt.getTime() <= now) {
    await db.session.delete({ where: { id } }).catch(() => undefined);
    return null;
  }
  // Sliding expiry: refresh at most once an hour. Cookies cannot be set while
  // rendering a Server Component, so only the DB row is extended here; the
  // cookie is re-issued on the next login.
  if (now - session.lastSeenAt.getTime() > SLIDING_REFRESH_MS) {
    await db.session.update({ where: { id }, data: { lastSeenAt: new Date(now) } });
  }
  return { id, expiresAt: session.expiresAt };
});

/** Use in every protected page, layout and server action. */
export async function requireSession(): Promise<SessionInfo> {
  const session = await getSession();
  if (!session) redirect("/login");
  return session;
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(sessionCookieName())?.value;
  if (token) {
    await getDb().session.deleteMany({ where: { id: hashToken(token) } });
  }
  jar.delete(sessionCookieName());
}

/**
 * CSRF defence layer 2 (for API route handlers): a per-session synchronizer token,
 * HMAC(SESSION_SECRET, sessionId). Rendered into a <meta> tag and echoed back in a header.
 */
export function csrfTokenFor(sessionId: string): string {
  return createHmac("sha256", env().SESSION_SECRET).update(`csrf:${sessionId}`).digest("base64url");
}

export function verifyCsrfToken(sessionId: string, token: string | null): boolean {
  if (!token) return false;
  const expected = Buffer.from(csrfTokenFor(sessionId));
  const actual = Buffer.from(token);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
