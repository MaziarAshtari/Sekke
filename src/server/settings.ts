import "server-only";
import { getDb, type DbOrTx } from "@/lib/db";
import { addDays, dayKeyOf, dayKeyToDbDate, dbDateToDayKey, type DayKey } from "@/lib/time";
import {
  DEFAULT_SETTINGS,
  parseStoredSettings,
  selectSettingsVersion,
  settingsSchema,
  type Settings,
} from "@/lib/settings/schema";
import { toJsonSafe, writeAudit } from "@/server/audit";

async function loadVersions(db: DbOrTx, upToDay?: DayKey) {
  const rows = await db.settingsVersion.findMany({
    where: upToDay ? { effectiveFrom: { lte: dayKeyToDbDate(upToDay) } } : undefined,
    orderBy: [{ effectiveFrom: "desc" }, { createdAt: "desc" }],
    take: upToDay ? 1 : undefined,
  });
  return rows.map((r) => ({ ...r, effectiveFrom: dbDateToDayKey(r.effectiveFrom) }));
}

/** Settings in effect on the given Tehran day (default: today). */
export async function getSettings(day: DayKey = dayKeyOf(), db: DbOrTx = getDb()): Promise<Settings> {
  const versions = await loadVersions(db, day);
  const v = selectSettingsVersion(versions, day);
  return v ? parseStoredSettings(v.values) : DEFAULT_SETTINGS;
}

/**
 * Loads every settings version once and returns a lookup of the settings in effect on any day.
 * Used by statistics, which need the rules of many days at once.
 */
export async function getSettingsByDay(db: DbOrTx = getDb()): Promise<(day: DayKey) => Settings> {
  const versions = await loadVersions(db);
  const cache = new Map<DayKey, Settings>();
  return (day) => {
    let s = cache.get(day);
    if (!s) {
      const v = selectSettingsVersion(versions, day);
      s = v ? parseStoredSettings(v.values) : DEFAULT_SETTINGS;
      cache.set(day, s);
    }
    return s;
  };
}

/** The newest scheduled version that has not taken effect yet, if any. */
export async function getPendingSettings(db: DbOrTx = getDb()) {
  const tomorrow = addDays(dayKeyOf(), 1);
  const row = await db.settingsVersion.findFirst({
    where: { effectiveFrom: { gte: dayKeyToDbDate(tomorrow) } },
    orderBy: [{ effectiveFrom: "desc" }, { createdAt: "desc" }],
  });
  return row ? { effectiveFrom: dbDateToDayKey(row.effectiveFrom), values: parseStoredSettings(row.values) } : null;
}

/**
 * Schedule new settings. Changes always take effect from the next Tehran day,
 * so today's rewards are computed with the rules that were known this morning.
 */
export async function scheduleSettings(input: unknown, db: DbOrTx = getDb()) {
  const values = settingsSchema.parse(input);
  const today = dayKeyOf();
  const effectiveFrom = addDays(today, 1);
  const before = await getSettings(effectiveFrom, db);
  const row = await db.settingsVersion.create({
    data: { effectiveFrom: dayKeyToDbDate(effectiveFrom), values: toJsonSafe(values)! },
  });
  await writeAudit(db, {
    action: "SETTINGS_SCHEDULED",
    entityType: "SettingsVersion",
    entityId: row.id,
    before,
    after: values,
    meta: { effectiveFrom },
  });
  return { effectiveFrom, values };
}
