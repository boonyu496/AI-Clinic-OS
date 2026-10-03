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
          throw new Error(`Applied migration checksum mismatch: ${name}`);
        }
        continue;
      }

      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query(
          "INSERT INTO integration_schema_migration (name, checksum) VALUES ($1, $2)",
          [name, checksum],
        );
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }
    }
  } finally {
    client.release();
  }
} finally {
  await pool.end();
}
