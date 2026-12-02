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

/** Extract the client IP as appended by the nearest reverse proxy (Caddy). */
export function clientIpFrom(headers: Headers): string {
  const xff = headers.get("x-forwarded-for");
  if (xff) {
    const parts = xff.split(",").map((p) => p.trim()).filter(Boolean);
    if (parts.length) return parts[parts.length - 1];
  }
  return headers.get("x-real-ip") ?? "unknown";
}
