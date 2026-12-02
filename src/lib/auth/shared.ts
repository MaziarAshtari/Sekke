/**
 * Edge/Node-agnostic auth constants and pure helpers (safe to import from proxy.ts).
 */

export const SESSION_COOKIE_SECURE = "__Host-sekke_session";
export const SESSION_COOKIE_INSECURE = "sekke_session";
export const CSRF_HEADER = "x-csrf-token";

export const LOGIN_WINDOW_MINUTES = 15;
export const LOGIN_MAX_FAILURES_PER_IP = 5;
// Single-user app: also cap failures across all IPs to slow distributed guessing.
export const LOGIN_MAX_FAILURES_GLOBAL = 20;

export type RateLimitDecision = { allowed: true } | { allowed: false; retryAfterSeconds: number };

/**
 * Decide whether a login attempt may proceed, given failed attempts inside the window.
 * `oldestRelevantFailureAt` is the failure that will expire first and unblock the caller.
 */
export function evaluateLoginRateLimit(input: {
  ipFailures: number;
  globalFailures: number;
  oldestRelevantFailureAt?: Date;
  now?: Date;
}): RateLimitDecision {
  const blocked =
    input.ipFailures >= LOGIN_MAX_FAILURES_PER_IP || input.globalFailures >= LOGIN_MAX_FAILURES_GLOBAL;
  if (!blocked) return { allowed: true };
  const now = (input.now ?? new Date()).getTime();
  const windowMs = LOGIN_WINDOW_MINUTES * 60_000;
  const expiresAt = input.oldestRelevantFailureAt ? input.oldestRelevantFailureAt.getTime() + windowMs : now + windowMs;
  return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((expiresAt - now) / 1000)) };
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function isSafeMethod(method: string): boolean {
  return SAFE_METHODS.has(method.toUpperCase());
}

/**
 * CSRF defence layer 1: every state-changing request must carry an Origin (or, as a
 * fallback, Referer) header that matches this app's origin. Browsers always send
 * Origin on cross-site POSTs, and attackers cannot forge it.
 */
export function isAllowedOrigin(input: {
  origin: string | null;
  referer: string | null;
  requestOrigin: string;
  appUrl?: string;
}): boolean {
  const allowed = new Set<string>([input.requestOrigin]);
  if (input.appUrl) {
    try {
      allowed.add(new URL(input.appUrl).origin);
    } catch {
      // Ignore malformed APP_URL; env validation reports it elsewhere.
    }
  }
  let candidate = input.origin;
  if (!candidate || candidate === "null") {
    if (!input.referer) return false;
    try {
      candidate = new URL(input.referer).origin;
    } catch {
      return false;
    }
  }
  return allowed.has(candidate);
}

/** Header Caddy injects (overwriting any client value) to prove a request came through it. */
export const PROXY_AUTH_HEADER = "x-sekke-proxy-auth";

/** Bucket used for every request whose forwarding headers cannot be trusted. */
export const UNTRUSTED_CLIENT_IP = "untrusted";

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** True only when the request carries Caddy's shared proxy secret. */
export function isFromTrustedProxy(headers: Headers, proxySecret: string | undefined): boolean {
  if (!proxySecret) return false;
  const presented = headers.get(PROXY_AUTH_HEADER);
  return presented !== null && constantTimeEqual(presented, proxySecret);
}

const FORWARDED_PROTOS = new Set(["http", "https"]);
// host[:port] or [ipv6][:port]; anything else in X-Forwarded-Host is ignored.
const HOST_PATTERN = /^(?:[a-z0-9.-]+|\[[0-9a-f:.]+\])(?::\d{1,5})?$/i;

/** First element of a possibly comma-joined forwarding header, trimmed and lower-cased. */
function firstForwardedValue(value: string | null): string | null {
  const first = value?.split(",")[0]?.trim().toLowerCase();
  return first ? first : null;
}

/**
 * Public origin (`proto://host`) of a request, for the CSRF origin check and the CSP.
 * X-Forwarded-Proto/Host are used only for requests carrying Caddy's proxy secret. In both
 * deployment modes Caddy forwards the original scheme and host: standalone it terminates TLS
 * itself; behind an existing reverse proxy (Nginx) it passes on that proxy's headers, which it
 * trusts only from the Docker host gateway / loopback. Malformed values fall back to `fallback`.
 */
export function publicRequestOrigin(
  headers: Headers,
  fallback: { protocol: string; host: string },
  proxySecret: string | undefined,
): string {
  const trusted = isFromTrustedProxy(headers, proxySecret);
  const fwdProto = trusted ? firstForwardedValue(headers.get("x-forwarded-proto")) : null;
  const fwdHost = trusted ? firstForwardedValue(headers.get("x-forwarded-host")) : null;
  const proto = fwdProto && FORWARDED_PROTOS.has(fwdProto) ? fwdProto : fallback.protocol.replace(/:$/, "");
  const host = fwdHost && HOST_PATTERN.test(fwdHost) ? fwdHost : (headers.get("host") ?? fallback.host);
  return `${proto}://${host}`;
}

/**
 * Client IP for rate limiting. X-Forwarded-For is honoured only for requests proven to come
 * from Caddy (which replaces any client-supplied X-Forwarded-For with the real peer address).
 * Anything else shares one bucket, so spoofed headers cannot dodge the per-IP limit.
 */
export function clientIpFrom(headers: Headers, proxySecret: string | undefined): string {
  if (!isFromTrustedProxy(headers, proxySecret)) return UNTRUSTED_CLIENT_IP;
  const xff = headers.get("x-forwarded-for");
  const parts = (xff ?? "").split(",").map((p) => p.trim()).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : UNTRUSTED_CLIENT_IP;
}
