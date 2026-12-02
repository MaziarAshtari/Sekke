import "server-only";
import type { DbOrTx } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";

export type AuditAction =
  | "CREATE"
  | "UPDATE"
  | "DELETE"
  | "LOGIN"
  | "LOGIN_FAILED_LOCKOUT"
  | "LOGOUT"
  | "PASSWORD_CHANGE"
  | "SETTINGS_SCHEDULED"
  | "ESTIMATE_CHANGE_REJECTED"
  | "LEISURE_CONFIRMED";

export type AuditInput = {
  action: AuditAction;
  entityType: string;
  entityId?: string | number | bigint | null;
  before?: unknown;
  after?: unknown;
  meta?: unknown;
};

/** Convert Prisma values (Decimal, BigInt, Date) into plain JSON. */
export function toJsonSafe(value: unknown): Prisma.InputJsonValue | undefined {
  if (value === undefined) return undefined;
  return JSON.parse(
    JSON.stringify(value, (_key, v) => {
      if (typeof v === "bigint") return v.toString();
      // Prisma.Decimal serializes via toJSON() to a string already.
      return v;
    }),
  ) as Prisma.InputJsonValue;
}

/** Write one append-only audit row. Call inside the same transaction as the change. */
export async function writeAudit(db: DbOrTx, input: AuditInput) {
  await db.auditLog.create({
    data: {
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId == null ? null : String(input.entityId),
      before: toJsonSafe(input.before ?? undefined),
      after: toJsonSafe(input.after ?? undefined),
      meta: toJsonSafe(input.meta ?? undefined),
    },
  });
}
