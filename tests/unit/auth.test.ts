import { describe, expect, it } from "vitest";
import {
  clientIpFrom,
  evaluateLoginRateLimit,
  isAllowedOrigin,
  isFromTrustedProxy,
  isSafeMethod,
  LOGIN_MAX_FAILURES_GLOBAL,
  LOGIN_MAX_FAILURES_PER_IP,
  PROXY_AUTH_HEADER,
  publicRequestOrigin,
  UNTRUSTED_CLIENT_IP,
} from "@/lib/auth/shared";

describe("login rate limit", () => {
  const now = new Date("2026-12-02T10:00:00Z");

  it("allows attempts under the limits", () => {
    expect(evaluateLoginRateLimit({ ipFailures: LOGIN_MAX_FAILURES_PER_IP - 1, globalFailures: 0, now })).toEqual({ allowed: true });
  });

  it("blocks an IP after too many failures until the oldest failure leaves the window", () => {
    const d = evaluateLoginRateLimit({
      ipFailures: LOGIN_MAX_FAILURES_PER_IP,
      globalFailures: LOGIN_MAX_FAILURES_PER_IP,
      oldestRelevantFailureAt: new Date("2026-12-02T09:50:00Z"),
      now,
    });
    expect(d).toEqual({ allowed: false, retryAfterSeconds: 5 * 60 });
  });

  it("blocks globally to slow distributed guessing", () => {
    const d = evaluateLoginRateLimit({ ipFailures: 0, globalFailures: LOGIN_MAX_FAILURES_GLOBAL, now });
    expect(d.allowed).toBe(false);
  });
});

describe("CSRF origin check", () => {
  const base = { requestOrigin: "https://sekke.example.com", referer: null };

  it("accepts same-origin requests", () => {
    expect(isAllowedOrigin({ ...base, origin: "https://sekke.example.com" })).toBe(true);
  });

  it("accepts APP_URL origin when the internal host differs", () => {
    expect(
      isAllowedOrigin({ origin: "https://sekke.example.com", referer: null, requestOrigin: "http://app:3000", appUrl: "https://sekke.example.com/" }),
    ).toBe(true);
  });

  it("rejects cross-site and missing origins", () => {
    expect(isAllowedOrigin({ ...base, origin: "https://evil.example" })).toBe(false);
    expect(isAllowedOrigin({ ...base, origin: null })).toBe(false);
    expect(isAllowedOrigin({ ...base, origin: "null" })).toBe(false);
  });

  it("falls back to the Referer origin", () => {
    expect(isAllowedOrigin({ ...base, origin: null, referer: "https://sekke.example.com/money" })).toBe(true);
    expect(isAllowedOrigin({ ...base, origin: null, referer: "https://evil.example/x" })).toBe(false);
  });

  it("treats only GET/HEAD/OPTIONS as safe", () => {
    expect(isSafeMethod("get")).toBe(true);
    expect(isSafeMethod("POST")).toBe(false);
    expect(isSafeMethod("DELETE")).toBe(false);
  });
});

describe("client IP", () => {
  const secret = "s".repeat(40);
  const viaCaddy = (extra: Record<string, string> = {}) =>
    new Headers({ [PROXY_AUTH_HEADER]: secret, ...extra });

  it("uses X-Forwarded-For for requests proven to come from Caddy", () => {
    expect(clientIpFrom(viaCaddy({ "x-forwarded-for": "203.0.113.9" }), secret)).toBe("203.0.113.9");
    expect(clientIpFrom(viaCaddy({ "x-forwarded-for": "1.1.1.1, 203.0.113.9" }), secret)).toBe("203.0.113.9");
  });

  it("ignores X-Forwarded-For without the proxy secret", () => {
    expect(clientIpFrom(new Headers({ "x-forwarded-for": "203.0.113.9" }), secret)).toBe(UNTRUSTED_CLIENT_IP);
  });

  it("ignores X-Forwarded-For with a wrong secret", () => {
    const h = new Headers({ [PROXY_AUTH_HEADER]: "x".repeat(40), "x-forwarded-for": "203.0.113.9" });
    expect(clientIpFrom(h, secret)).toBe(UNTRUSTED_CLIENT_IP);
    expect(isFromTrustedProxy(h, secret)).toBe(false);
  });

  it("trusts nothing when no proxy secret is configured", () => {
    expect(clientIpFrom(viaCaddy({ "x-forwarded-for": "203.0.113.9" }), undefined)).toBe(UNTRUSTED_CLIENT_IP);
  });
});

describe("public request origin (CSRF check, CSP)", () => {
  const secret = "s".repeat(40);
  // What the app sees from Caddy: plain HTTP on app:3000, original scheme/host in X-Forwarded-*.
  const internal = { protocol: "http:", host: "app:3000" };
  const viaCaddy = (extra: Record<string, string>) => new Headers({ [PROXY_AUTH_HEADER]: secret, ...extra });

  it("uses the forwarded https origin when TLS ends at Nginx in front of Caddy", () => {
    const h = viaCaddy({ host: "sekke.example.com", "x-forwarded-proto": "https", "x-forwarded-host": "sekke.example.com" });
    const origin = publicRequestOrigin(h, internal, secret);
    expect(origin).toBe("https://sekke.example.com");
    expect(isAllowedOrigin({ origin: "https://sekke.example.com", referer: null, requestOrigin: origin })).toBe(true);
    expect(isAllowedOrigin({ origin: "https://evil.example", referer: null, requestOrigin: origin })).toBe(false);
  });

  it("takes the first value of comma-joined forwarding headers", () => {
    const h = viaCaddy({ "x-forwarded-proto": "https, http", "x-forwarded-host": "sekke.example.com, app:3000" });
    expect(publicRequestOrigin(h, internal, secret)).toBe("https://sekke.example.com");
  });

  it("ignores forwarding headers without the proxy secret", () => {
    const h = new Headers({ host: "app:3000", "x-forwarded-proto": "https", "x-forwarded-host": "evil.example" });
    expect(publicRequestOrigin(h, internal, secret)).toBe("http://app:3000");
  });

  it("ignores malformed forwarded values", () => {
    const h = viaCaddy({ host: "sekke.example.com", "x-forwarded-proto": "javascript", "x-forwarded-host": "evil.example/path" });
    expect(publicRequestOrigin(h, internal, secret)).toBe("http://sekke.example.com");
  });

  it("accepts APP_URL even when the forwarded scheme is missing", () => {
    const origin = publicRequestOrigin(viaCaddy({ host: "sekke.example.com" }), internal, secret);
    expect(origin).toBe("http://sekke.example.com");
    expect(
      isAllowedOrigin({ origin: "https://sekke.example.com", referer: null, requestOrigin: origin, appUrl: "https://sekke.example.com" }),
    ).toBe(true);
  });
});
