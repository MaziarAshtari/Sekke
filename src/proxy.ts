import { NextResponse, type NextRequest } from "next/server";
import {
  isAllowedOrigin,
  isFromTrustedProxy,
  isSafeMethod,
  SESSION_COOKIE_INSECURE,
  SESSION_COOKIE_SECURE,
} from "@/lib/auth/shared";

const PUBLIC_PATHS = ["/login", "/api/health", "/manifest.webmanifest", "/sw.js", "/offline"];

function isPublic(pathname: string) {
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

function requestOrigin(req: NextRequest): string {
  // Forwarding headers are client-controlled unless the request provably came through Caddy.
  const trusted = isFromTrustedProxy(req.headers, process.env.PROXY_SECRET);
  const fwdProto = trusted ? req.headers.get("x-forwarded-proto") : null;
  const fwdHost = trusted ? req.headers.get("x-forwarded-host") : null;
  const proto = fwdProto ?? req.nextUrl.protocol.replace(":", "");
  const host = fwdHost ?? req.headers.get("host") ?? req.nextUrl.host;
  return `${proto}://${host}`;
}

function buildCsp(nonce: string, isDev: boolean, isHttps: boolean) {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    // Inline style attributes are needed by React/Framer Motion; scripts stay nonce-locked.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self'${isDev ? " ws: wss:" : ""}`,
    "manifest-src 'self'",
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    // Only behind HTTPS; otherwise a plain-HTTP local run would break its own assets.
    ...(isHttps ? ["upgrade-insecure-requests"] : []),
  ].join("; ");
}

export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;

  // CSRF: reject state-changing requests that do not come from this origin.
  if (!isSafeMethod(req.method)) {
    const ok = isAllowedOrigin({
      origin: req.headers.get("origin"),
      referer: req.headers.get("referer"),
      requestOrigin: requestOrigin(req),
      appUrl: process.env.APP_URL,
    });
    if (!ok) {
      console.warn(`[security] Blocked cross-origin ${req.method} ${pathname}`);
      return new NextResponse("Forbidden", { status: 403 });
    }
  }

  // Cheap auth gate; the session is fully validated server-side in every page and action.
  const hasSession = req.cookies.has(SESSION_COOKIE_SECURE) || req.cookies.has(SESSION_COOKIE_INSECURE);
  if (!hasSession && !isPublic(pathname)) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(url);
  }

  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const csp = buildCsp(nonce, process.env.NODE_ENV === "development", requestOrigin(req).startsWith("https:"));
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);
  const res = NextResponse.next({ request: { headers: requestHeaders } });
  res.headers.set("Content-Security-Policy", csp);
  return res;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|robots.txt|icons/|fonts/).*)"],
};
