import { describe, expect, it } from "vitest";
import {
  clientIpFrom,
  evaluateLoginRateLimit,
  isAllowedOrigin,
  isSafeMethod,
  LOGIN_MAX_FAILURES_GLOBAL,
  LOGIN_MAX_FAILURES_PER_IP,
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
  it("uses the address appended by the nearest proxy", () => {
    expect(clientIpFrom(new Headers({ "x-forwarded-for": "1.1.1.1, 203.0.113.9" }))).toBe("203.0.113.9");
    expect(clientIpFrom(new Headers())).toBe("unknown");
  });
});
