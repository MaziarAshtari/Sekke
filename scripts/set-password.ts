/**
 * Change the login password and sign out all sessions.
 * Usage: NEW_PASSWORD='...' npm run set-password
 * (reads from the NEW_PASSWORD env var so the password never appears in shell history).
 */
import { PrismaPg } from "@prisma/adapter-pg";
import { hash } from "@node-rs/argon2";
import { PrismaClient } from "../src/generated/prisma/client";

const ARGON2 = { memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

async function main() {
  const url = process.env.DATABASE_URL;
  const password = process.env.NEW_PASSWORD;
  if (!url) throw new Error("DATABASE_URL is required");
  if (!password || password.length < 10) throw new Error("NEW_PASSWORD must be set and at least 10 characters long");
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  try {
    const passwordHash = await hash(password, ARGON2);
    await db.$transaction([
      db.appUser.upsert({ where: { id: 1 }, create: { id: 1, passwordHash }, update: { passwordHash } }),
      db.session.deleteMany({}),
      db.auditLog.create({ data: { action: "PASSWORD_CHANGE", entityType: "AppUser", entityId: "1", meta: { source: "cli" } } }),
    ]);
    console.info("[set-password] Password updated; all sessions were signed out");
  } finally {
    await db.$disconnect();
  }
}

main().catch((err) => {
  console.error("[set-password] Failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
