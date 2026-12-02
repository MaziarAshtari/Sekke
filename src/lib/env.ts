import "server-only";
import { z } from "zod";

// Docker Compose passes unset optional variables as empty strings.
function optionalText<T extends z.ZodType>(inner: T) {
  return z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), inner.optional());
}

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  SESSION_SECRET: z.string().min(32, "SESSION_SECRET must be at least 32 characters"),
  // Public origin of the app, e.g. https://sekke.example.com. Used for CSRF origin checks.
  APP_URL: z.url().optional(),
  // Shared secret Caddy sends in X-Sekke-Proxy-Auth; forwarding headers are trusted only with it.
  PROXY_SECRET: z.string().min(32, "PROXY_SECRET must be at least 32 characters").optional(),
  // Set to "false" only for plain-HTTP local testing of a production build.
  COOKIE_SECURE: z.enum(["true", "false"]).optional(),
  SESSION_TTL_DAYS: z.coerce.number().int().positive().default(30),
  // Web Push (optional). Generate the key pair with `npx web-push generate-vapid-keys`.
  VAPID_PUBLIC_KEY: optionalText(z.string().regex(/^[A-Za-z0-9_-]{80,100}$/, "VAPID_PUBLIC_KEY must be a base64url key")),
  VAPID_PRIVATE_KEY: optionalText(z.string().regex(/^[A-Za-z0-9_-]{40,50}$/, "VAPID_PRIVATE_KEY must be a base64url key")),
  // Contact for push services: "mailto:you@example.com" or an https URL.
  VAPID_SUBJECT: optionalText(z.string().regex(/^(mailto:\S+@\S+|https:\/\/\S+)$/, "VAPID_SUBJECT must be mailto: or https:")),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

export function env(): Env {
  if (!cached) {
    const parsed = schema.safeParse(process.env);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
      throw new Error(`Invalid environment configuration: ${issues}`);
    }
    cached = parsed.data;
  }
  return cached;
}

export function cookieSecure(): boolean {
  const e = env();
  if (e.COOKIE_SECURE) return e.COOKIE_SECURE === "true";
  return e.NODE_ENV === "production";
}

export type PushConfig = { publicKey: string; privateKey: string; subject: string };

/** VAPID settings, or null when Web Push is not configured (all three variables are required). */
export function pushConfig(): PushConfig | null {
  const e = env();
  if (!e.VAPID_PUBLIC_KEY || !e.VAPID_PRIVATE_KEY || !e.VAPID_SUBJECT) return null;
  return { publicKey: e.VAPID_PUBLIC_KEY, privateKey: e.VAPID_PRIVATE_KEY, subject: e.VAPID_SUBJECT };
}
