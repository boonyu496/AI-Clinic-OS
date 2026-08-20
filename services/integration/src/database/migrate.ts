import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import { z } from "zod";

const migrationEnvironmentSchema = z.object({
  DATABASE_URL: z.string().url(),
});

const environment = migrationEnvironmentSchema.parse(process.env);
const migrationsDirectory = fileURLToPath(
  new URL("../../migrations/", import.meta.url),
);
const pool = new Pool({ connectionString: environment.DATABASE_URL });

function emitMigrationLog(
  level: "info" | "error",
  event: "migration.started" | "migration.completed" | "migration.failed",
  fields: { migration_id?: string; error_code?: string } = {},
): void {
  try {
    process.stdout.write(
      `${JSON.stringify({
        timestamp: new Date().toISOString(),
        level,
        service: "clinic-integration",
        environment: process.env.NODE_ENV ?? "development",
        event,
        ...fields,
      })}\n`,
    );
  } catch {
    // Operational output must not alter migration behavior.
  }
}

try {
  const client = await pool.connect();
  try {
    await client.query(`CREATE TABLE IF NOT EXISTS integration_schema_migration (
      name VARCHAR(255) PRIMARY KEY,
      checksum CHAR(64) NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`);

    const migrationNames = (await readdir(migrationsDirectory))
      .filter((name) => name.endsWith(".sql"))
      .sort();

    for (const name of migrationNames) {
      const sql = await readFile(`${migrationsDirectory}/${name}`, "utf8");
      const checksum = createHash("sha256").update(sql).digest("hex");
      const existing = await client.query<{ checksum: string }>(
        "SELECT checksum FROM integration_schema_migration WHERE name = $1",
        [name],
      );

      if (existing.rows[0]) {
        if (existing.rows[0].checksum !== checksum) {
          emitMigrationLog("error", "migration.failed", {
            migration_id: name,
            error_code: "MIGRATION_CHECKSUM_MISMATCH",
          });
          throw new Error(`Applied migration checksum mismatch: ${name}`);
        }
        continue;
      }

      emitMigrationLog("info", "migration.started", { migration_id: name });
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query(
          "INSERT INTO integration_schema_migration (name, checksum) VALUES ($1, $2)",
          [name, checksum],
        );
        await client.query("COMMIT");
        emitMigrationLog("info", "migration.completed", {
          migration_id: name,
        });
      } catch (error) {
        await client.query("ROLLBACK");
        emitMigrationLog("error", "migration.failed", {
          migration_id: name,
          error_code: "MIGRATION_EXECUTION_FAILED",
        });
        throw error;
      }
    }
  } finally {
    client.release();
  }
} catch (error) {
  emitMigrationLog("error", "migration.failed", {
    error_code: "MIGRATION_RUNNER_FAILED",
  });
  throw error;
} finally {
  await pool.end();
}
