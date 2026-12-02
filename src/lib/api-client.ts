import { CSRF_HEADER } from "@/lib/auth/shared";

/** fetch() wrapper for API routes: same-origin credentials plus the CSRF token header. */
export function apiFetch(input: string, init: RequestInit = {}) {
  const token = document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content ?? "";
  const headers = new Headers(init.headers);
  headers.set(CSRF_HEADER, token);
  return fetch(input, { ...init, headers, credentials: "same-origin" });
}
