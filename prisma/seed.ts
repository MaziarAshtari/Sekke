/**
 * Idempotent seed: default settings and the single user (from INITIAL_PASSWORD).
 * Contains no personal or financial data.
 */
import { PrismaPg } from "@prisma/adapter-pg";
import { hash } from "@node-rs/argon2";
import { PrismaClient } from "../src/generated/prisma/client";
import { DEFAULT_SETTINGS } from "../src/lib/settings/schema";

const ARGON2 = { memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required");
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  try {
    const settingsCount = await db.settingsVersion.count();
    if (settingsCount === 0) {
      // Effective since "forever" so the very first day already has rules.
      const row = await db.settingsVersion.create({
        data: { effectiveFrom: new Date("2000-01-01T00:00:00.000Z"), values: DEFAULT_SETTINGS },
      });
      await db.auditLog.create({
        data: { action: "CREATE", entityType: "SettingsVersion", entityId: row.id.toString(), after: DEFAULT_SETTINGS, meta: { source: "seed" } },
      });
      console.info("[seed] Inserted default settings");
    } else {
      console.info("[seed] Settings already present, skipping");
    }

    const user = await db.appUser.findUnique({ where: { id: 1 } });
    if (!user) {
      const initial = process.env.INITIAL_PASSWORD;
      if (!initial) {
        console.warn("[seed] INITIAL_PASSWORD is not set; the user will be created on first login once it is set");
      } else {
        await db.appUser.create({ data: { id: 1, passwordHash: await hash(initial, ARGON2) } });
        await db.auditLog.create({
          data: { action: "CREATE", entityType: "AppUser", entityId: "1", meta: { source: "seed" } },
        });
        console.info("[seed] Created user from INITIAL_PASSWORD");
      }
    } else {
      console.info("[seed] User already exists, skipping");
    }
  } finally {
    await db.$disconnect();
  }
}

main().catch((err) => {
  console.error("[seed] Failed", err);
  process.exit(1);
});
