import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { Pool } from "pg";
import {
  liveIntegrationEnabled,
  requireLiveLabEnv,
} from "./aci0139-live-env.js";

const migratePath = fileURLToPath(
  new URL("../../database/migrate.ts", import.meta.url),
);
const integrationRoot = fileURLToPath(new URL("../../../", import.meta.url));

describe.skipIf(!liveIntegrationEnabled())(
  "ACI-0139 isolated PostgreSQL migrations",
  () => {
    if (!liveIntegrationEnabled()) return;
    const env = requireLiveLabEnv();
    const pool = new Pool({ connectionString: env.databaseUrl });

    afterAll(async () => {
      await pool.end();
    });

    function migrate(): void {
      execFileSync("corepack", ["pnpm", "exec", "tsx", migratePath], {
        cwd: integrationRoot,
        env: { ...process.env, DATABASE_URL: env.databaseUrl },
        stdio: "pipe",
        shell: true,
      });
    }

    it("applies 0008/0009/0010, is idempotent, and rolls back via documented SQL", async () => {
      migrate();
      migrate();

      const tables = await pool.query<{ table_name: string }>(
        `SELECT table_name
         FROM information_schema.tables
         WHERE table_schema = 'public'
           AND table_name IN (
             'patient_confirmation_audit_event',
             'clinical_access_audit_event',
             'clinical_write_intent',
             'clinical_write_audit_event'
           )
         ORDER BY table_name`,
      );
      expect(tables.rows.map((row) => row.table_name)).toEqual([
        "clinical_access_audit_event",
        "clinical_write_audit_event",
        "clinical_write_intent",
        "patient_confirmation_audit_event",
      ]);

      const columns = await pool.query<{ column_name: string }>(
        `SELECT column_name
         FROM information_schema.columns
         WHERE table_name = 'clinical_write_intent'
           AND column_name IN ('previous_version', 'reason_code', 'reason_text_hash')
         ORDER BY column_name`,
      );
      expect(columns.rows.map((row) => row.column_name)).toEqual([
        "previous_version",
        "reason_code",
        "reason_text_hash",
      ]);

      await pool.query(`
        ALTER TABLE clinical_write_audit_event
          DROP COLUMN IF EXISTS reason_text_hash,
          DROP COLUMN IF EXISTS reason_code,
          DROP COLUMN IF EXISTS previous_resource_hash,
          DROP COLUMN IF EXISTS previous_version;
        ALTER TABLE clinical_write_intent
          DROP COLUMN IF EXISTS reason_text_hash,
          DROP COLUMN IF EXISTS reason_code,
          DROP COLUMN IF EXISTS previous_resource_hash,
          DROP COLUMN IF EXISTS previous_version;
        DROP INDEX IF EXISTS clinical_access_audit_encounter_idx;
        ALTER TABLE clinical_access_audit_event DROP COLUMN IF EXISTS encounter_id;
        DROP TABLE IF EXISTS clinical_write_audit_event;
        DROP TABLE IF EXISTS clinical_write_intent;
        DROP TABLE IF EXISTS clinical_access_audit_event;
        DELETE FROM integration_schema_migration
          WHERE name IN (
            '0009_create_clinical_record_audit_intent.sql',
            '0010_add_care_relationship_and_correction_audit.sql'
          );
      `);

      migrate();

      const restored = await pool.query<{ column_name: string }>(
        `SELECT column_name
         FROM information_schema.columns
         WHERE table_name = 'clinical_access_audit_event'
           AND column_name = 'encounter_id'`,
      );
      expect(restored.rows).toHaveLength(1);
    });
  },
);
