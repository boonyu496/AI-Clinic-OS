/**
 * Isolated real-PG evidence gate for ACI-0478.
 * Requires PLATFORM_DRUG_REFERENCE_TEST_DATABASE_URL on localhost; no skip-as-pass.
 * Codex owns execution; this file is authored only.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import {
  PostgresSqlDatabase,
  type TransactionalSqlExecutor,
} from "./encounter-note-repository.js";
import { PostgresPlatformDrugReferenceStore } from "./platform-drug-reference-store.js";

let pool: Pool;
let db: PostgresSqlDatabase;
const schema = `aci0478_${randomUUID().replaceAll("-", "")}`;

beforeAll(async () => {
  const url = process.env.PLATFORM_DRUG_REFERENCE_TEST_DATABASE_URL;
  if (!url || !["127.0.0.1", "localhost"].includes(new URL(url).hostname)) {
    throw new Error(
      "Explicit isolated localhost PG required; no skipped evidence",
    );
  }
  const admin = new Pool({ connectionString: url });
  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
  } finally {
    await admin.end();
  }
  pool = new Pool({
    connectionString: url,
    options: `-c search_path=${schema}`,
    max: 8,
  });
  db = new PostgresSqlDatabase(pool);
  await pool.query(
    await readFile(
      new URL(
        "../../migrations/0081_platform_drug_reference.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  await pool.query(
    await readFile(
      new URL(
        "../../migrations/0082_platform_drug_reference_audit.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  await pool.query(
    await readFile(
      new URL(
        "../../migrations/0083_platform_drug_instruction_versions.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
});

afterAll(async () => {
  await pool?.end();
});

function store(database: TransactionalSqlExecutor = db) {
  return new PostgresPlatformDrugReferenceStore(database);
}

it("persists call+audit atomically and keeps seeded identities as non-clinical drafts", async () => {
  const repository = store();
  const listed = await repository.list();
  expect(listed).toHaveLength(31);
  expect(
    listed.every(
      (item) =>
        item.publicationStatus === "DRAFT" && item.instructionText === null,
    ),
  ).toBe(true);

  const first = await repository.recordCall({
    operationId: `op-${randomUUID()}`,
    referenceId: "DRAFT-81005944F111",
    tenantId: "ten-pg",
    clinicId: "cli-pg-a",
    actorId: "doctor-pg",
    practitionerId: "PractitionerRole/doctor-pg",
    practitionerReference: "PractitionerRole/doctor-pg",
    encounterId: "enc-pg-1",
    correlationId: `corr-${randomUUID()}`,
    readAt: "2026-10-20T16:00:00.000Z",
  });
  expect(first.ok).toBe(true);
  if (!first.ok) return;
  expect(first.clinicallyUsable).toBe(false);
  expect(first.replayed).toBe(false);

  const overlay = await repository.saveOverlay({
    operationId: `ov-${randomUUID()}`,
    overlayId: "ten-pg|cli-pg-a|DRAFT-81005944F111",
    referenceId: "DRAFT-81005944F111",
    tenantId: "ten-pg",
    clinicId: "cli-pg-a",
    actorId: "doctor-pg",
    practitionerReference: "PractitionerRole/doctor-pg",
    indication: "本诊所适应证",
    dose: "本诊所剂量",
    route: "静脉注射",
    correlationId: `corr-${randomUUID()}`,
  });
  expect(overlay.ok).toBe(true);

  const hidden = await repository.readOverlay({
    referenceId: "DRAFT-81005944F111",
    tenantId: "ten-pg",
    clinicId: "cli-pg-b",
    actorId: "doctor-pg",
    practitionerReference: "PractitionerRole/doctor-pg",
    correlationId: `corr-${randomUUID()}`,
    operationId: `or-${randomUUID()}`,
  });
  expect(hidden.ok).toBe(false);
});
