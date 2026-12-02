import "server-only";
import { NextResponse } from "next/server";
import { CSRF_HEADER } from "@/lib/auth/shared";
import { getSession, verifyCsrfToken, type SessionInfo } from "@/server/auth/session";

type Handler = (req: Request, session: SessionInfo) => Promise<Response>;

/**
 * Wrap an API route handler: requires a valid session and, for mutating methods,
 * the per-session CSRF token header (on top of the Origin check in proxy.ts).
 */
export function apiHandler(handler: Handler) {
  return async (req: Request): Promise<Response> => {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    if (!["GET", "HEAD", "OPTIONS"].includes(req.method) && !verifyCsrfToken(session.id, req.headers.get(CSRF_HEADER))) {
      return NextResponse.json({ error: "invalid_csrf_token" }, { status: 403 });
    }
    try {
      return await handler(req, session);
    } catch (err) {
      console.error(`[api] ${req.method} ${new URL(req.url).pathname} failed`, err);
      return NextResponse.json({ error: "internal_error" }, { status: 500 });
    }
  };
}
