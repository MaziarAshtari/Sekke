import "server-only";
import { z } from "zod";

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

// Web Push is optional and validated on its own: a missing or malformed key turns push off
// (with a warning) instead of stopping the whole app. Generate keys with
// `npx web-push generate-vapid-keys`. Docker Compose passes unset variables as empty strings.
const pushSchema = z.object({
  VAPID_PUBLIC_KEY: z.string().regex(/^[A-Za-z0-9_-]{80,100}$/, "must be a base64url public key"),
  VAPID_PRIVATE_KEY: z.string().regex(/^[A-Za-z0-9_-]{40,50}$/, "must be a base64url private key"),
  // Contact for push services: "mailto:you@example.com" or an https URL.
  VAPID_SUBJECT: z.string().regex(/^(mailto:\S+@\S+|https:\/\/\S+)$/, "must start with mailto: or https://"),
});

export type PushConfig = { publicKey: string; privateKey: string; subject: string };

let pushCached: { value: PushConfig | null } | undefined;

/** VAPID settings, or null when Web Push is not configured or misconfigured. */
export function pushConfig(): PushConfig | null {
  if (pushCached) return pushCached.value;
  const vars = {
    VAPID_PUBLIC_KEY: process.env.VAPID_PUBLIC_KEY?.trim() ?? "",
    VAPID_PRIVATE_KEY: process.env.VAPID_PRIVATE_KEY?.trim() ?? "",
    VAPID_SUBJECT: process.env.VAPID_SUBJECT?.trim() ?? "",
  };
  let value: PushConfig | null = null;
  if (vars.VAPID_PUBLIC_KEY || vars.VAPID_PRIVATE_KEY) {
    const parsed = pushSchema.safeParse(vars);
    if (parsed.success) {
      value = { publicKey: parsed.data.VAPID_PUBLIC_KEY, privateKey: parsed.data.VAPID_PRIVATE_KEY, subject: parsed.data.VAPID_SUBJECT };
    } else {
      const issues = parsed.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ");
      console.warn(`[push] Web Push disabled, invalid VAPID configuration: ${issues}`);
    }
  }
  pushCached = { value };
  return value;
}