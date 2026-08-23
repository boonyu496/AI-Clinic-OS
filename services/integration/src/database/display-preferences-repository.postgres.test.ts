import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { Pool } from "pg";
import { PostgresSqlDatabase } from "./encounter-note-repository.js";
import { PostgresDisplayPreferencesRepository } from "./display-preferences-repository.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const describeWithPostgres = testDatabaseUrl ? describe : describe.skip;

describeWithPostgres("PostgresDisplayPreferencesRepository integration", () => {
  const pool = new Pool({ connectionString: testDatabaseUrl });
  const database = new PostgresSqlDatabase(pool);
  const repository = new PostgresDisplayPreferencesRepository(database);
  const staffId = "00000000-0000-4000-8000-000000001100";

  beforeEach(async () => {
    await database.query(
      "TRUNCATE staff_display_preference, identity_clinic_membership, identity_user CASCADE",
      [],
    );
    await database.query(
      `INSERT INTO identity_user (id, issuer, subject)
         VALUES ($1, 'https://idp.example.test', 'display-preference-user')`,
      [staffId],
    );
    await database.query(
      `INSERT INTO identity_clinic_membership (
           id, user_id, tenant_id, clinic_id
         ) VALUES ($1, $2, 'tenant-a', 'clinic-a')`,
      ["00000000-0000-4000-8000-000000001101", staffId],
    );
  });

  afterAll(async () => {
    await pool.end();
  });

  it("inserts, reads and version-updates one exact staff clinic scope", async () => {
    await expect(
      repository.save({
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        staffId,
        fontSize: "LARGE",
        expectedVersion: 0,
        idempotencyKey: "pg-display-create-1",
      }),
    ).resolves.toMatchObject({ fontSize: "LARGE", version: 1 });
    await expect(
      repository.save({
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        staffId,
        fontSize: "LARGE",
        expectedVersion: 0,
        idempotencyKey: "pg-display-create-1",
      }),
    ).resolves.toMatchObject({ fontSize: "LARGE", version: 1 });

    await expect(
      repository.find({
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        staffId,
      }),
    ).resolves.toMatchObject({ fontSize: "LARGE", version: 1 });
    await expect(
      repository.find({
        tenantId: "tenant-a",
        clinicId: "clinic-b",
        staffId,
      }),
    ).resolves.toBeUndefined();

    await expect(
      repository.save({
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        staffId,
        fontSize: "EXTRA_LARGE",
        expectedVersion: 1,
        idempotencyKey: "pg-display-update-1",
      }),
    ).resolves.toMatchObject({ fontSize: "EXTRA_LARGE", version: 2 });
    await expect(
      repository.save({
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        staffId,
        fontSize: "STANDARD",
        expectedVersion: 1,
        idempotencyKey: "pg-display-stale-1",
      }),
    ).resolves.toBeUndefined();
    await expect(
      repository.save({
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        staffId,
        fontSize: "STANDARD",
        expectedVersion: 2,
        idempotencyKey: "pg-display-create-1",
      }),
    ).rejects.toMatchObject({
      name: "DisplayPreferencesIdempotencyConflictError",
    });
  });

  it("rejects a preference scope without an exact identity membership", async () => {
    await expect(
      database.query(
        `INSERT INTO staff_display_preference (
             tenant_id, clinic_id, user_id, font_size
           ) VALUES ('tenant-a', 'clinic-b', $1, 'LARGE')`,
        [staffId],
      ),
    ).rejects.toMatchObject({ code: "23503" });
  });
});
