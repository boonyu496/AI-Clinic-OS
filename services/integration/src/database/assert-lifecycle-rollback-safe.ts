import { Pool } from "pg";
import { z } from "zod";

const environment = z
  .object({ DATABASE_URL: z.string().url() })
  .parse(process.env);
const pool = new Pool({ connectionString: environment.DATABASE_URL });

try {
  const result = await pool.query<{ blocked_count: string }>(
    `SELECT COUNT(*)::text AS blocked_count
       FROM platform_clinic_registry
      WHERE status <> 'ACTIVE'`,
  );
  const blockedCount = Number(result.rows[0]?.blocked_count ?? "0");
  if (blockedCount > 0) {
    throw new Error(
      `ROLLBACK_BLOCKED_NON_ACTIVE_PLATFORM_CLINICS:${blockedCount}`,
    );
  }
  process.stdout.write("PLATFORM_LIFECYCLE_ROLLBACK_PRECHECK=PASS\n");
} finally {
  await pool.end();
}
