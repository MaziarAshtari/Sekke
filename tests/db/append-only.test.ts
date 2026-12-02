/**
 * Database-level guarantees. Runs only when TEST_DATABASE_URL points at a migrated database
 * (CI does this); skipped otherwise.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("append-only tables", () => {
  let client: pg.Client;

  beforeAll(async () => {
    client = new pg.Client({ connectionString: url });
    await client.connect();
  });

  afterAll(async () => {
    await client?.end();
  });

  const cases = [
    { table: "audit_log", insert: `INSERT INTO audit_log (action, entity_type) VALUES ('TEST', 'Test') RETURNING id` },
    {
      table: "ledger_entry",
      insert: `INSERT INTO ledger_entry (day, delta, reason) VALUES ('2026-12-02', 1.5, 'CORRECTION') RETURNING id`,
    },
    {
      table: "settings_version",
      insert: `INSERT INTO settings_version (effective_from, values) VALUES ('2099-01-01', '{}') RETURNING id`,
    },
  ];

  for (const c of cases) {
    it(`${c.table} rejects UPDATE, DELETE and TRUNCATE`, async () => {
      const { rows } = await client.query(c.insert);
      const id = rows[0].id;
      await expect(client.query(`UPDATE ${c.table} SET id = id WHERE id = $1`, [id])).rejects.toThrow(/append-only/);
      await expect(client.query(`DELETE FROM ${c.table} WHERE id = $1`, [id])).rejects.toThrow(/append-only/);
      await expect(client.query(`TRUNCATE ${c.table}`)).rejects.toThrow(/append-only/);
    });
  }

  it("allows only one running timer", async () => {
    await client.query("BEGIN");
    try {
      // Start from a state without a running timer; rolled back with the rest of the test.
      await client.query(`DELETE FROM time_entry WHERE ended_at IS NULL`);
      await client.query(
        `INSERT INTO time_entry (id, category, source, started_at, updated_at) VALUES (gen_random_uuid(), 'WORK', 'TIMER', now(), now())`,
      );
      await expect(
        client.query(
          `INSERT INTO time_entry (id, category, source, started_at, updated_at) VALUES (gen_random_uuid(), 'BREAK', 'TIMER', now(), now())`,
        ),
      ).rejects.toThrow(/time_entry_one_running/);
    } finally {
      await client.query("ROLLBACK");
    }
  });
});
