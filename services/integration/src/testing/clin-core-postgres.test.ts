import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PostgresSqlDatabase } from "../database/encounter-note-repository.js";
import type { TransactionalSqlExecutor } from "../database/encounter-note-repository.js";
import { PostgresPatientConfirmationGate } from "../database/patient-confirmation-gate.js";

// Explicit synthetic database only. Never truncate shared application tables.
const url = process.env.CLIN_CORE_TEST_DATABASE_URL;
const schema = `aci0285_${randomUUID().replaceAll("-", "")}`;
const context = { tenantId: "synthetic-tenant", clinicId: "synthetic-clinic" };
const run = url ? describe : describe.skip;

run("CLIN-CORE real PostgreSQL transaction and operation integrity", () => {
  const admin = new Pool({ connectionString: url });
  const pool = new Pool({
    connectionString: url,
    options: `-c search_path=${schema}`,
  });
  const database = new PostgresSqlDatabase(pool);
  const gate = new PostgresPatientConfirmationGate(database);
  let created = false;
  beforeAll(async () => {
    await admin.query(`CREATE SCHEMA "${schema}"`);
    created = true;
    for (const name of [
      "0008_create_patient_confirmation_audit_event.sql",
      "0024_create_patient_confirmation_receipt.sql",
      "0026_add_patient_confirmation_encounter_id.sql",
      "0027_create_appointment_workflow_audit.sql",
      "0064_clin_core_operation_integrity.sql",
    ]) {
      await database.query(
        await readFile(
          new URL(`../../migrations/${name}`, import.meta.url),
          "utf8",
        ),
        [],
      );
    }
  });
  afterAll(async () => {
    await pool.end();
    // schema is a UUID-generated test namespace that this suite created.
    if (created) await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
    await admin.end();
  });
  function issueInput(patientId = randomUUID()) {
    return {
      context,
      patientId,
      actorId: "synthetic-doctor",
      idempotencyKey: randomUUID(),
      confirmationId: randomUUID(),
    };
  }
  async function issue(input: ReturnType<typeof issueInput>) {
    return gate.withAuditTransaction(async (g, audit) => {
      const receipt = await g.issue(input);
      await audit.recordConfirmation({
        ...input,
        confirmationId: receipt.id,
        actorRole: "DOCTOR",
        correlationId: randomUUID(),
      });
      return receipt;
    });
  }
  function faultDatabase(): TransactionalSqlExecutor {
    return {
      query: (sql, values) => database.query(sql, values),
      transaction: (work) =>
        database.transaction((tx) =>
          work({
            query: (sql, values) => {
              if (sql.includes("INSERT INTO patient_confirmation_audit_event"))
                throw new Error("synthetic audit fault");
              return tx.query(sql, values);
            },
          }),
        ),
    };
  }
  it("rolls back receipt when audit INSERT fails", async () => {
    const input = issueInput();
    const failed = new PostgresPatientConfirmationGate(faultDatabase());
    await expect(
      failed.withAuditTransaction(async (g, a) => {
        await g.issue(input);
        await a.recordConfirmation({
          ...input,
          actorRole: "DOCTOR",
          correlationId: randomUUID(),
        });
      }),
    ).rejects.toThrow("synthetic audit fault");
    expect(
      (
        await database.query(
          "SELECT id FROM patient_confirmation_receipt WHERE id = $1",
          [input.confirmationId],
        )
      ).rows,
    ).toHaveLength(0);
  });
  it("rolls back binding when audit INSERT fails", async () => {
    const input = issueInput();
    await issue(input);
    const failed = new PostgresPatientConfirmationGate(faultDatabase());
    await expect(
      failed.withAuditTransaction(async (g, a) => {
        const binding = { ...input, encounterIdempotencyKey: "original-key" };
        await g.bindToEncounter(binding);
        await a.recordEncounterBinding({
          ...binding,
          actorRole: "DOCTOR",
          correlationId: randomUUID(),
        });
      }),
    ).rejects.toThrow("synthetic audit fault");
    const row = await database.query<{
      encounter_idempotency_key_hash: string | null;
    }>(
      "SELECT encounter_idempotency_key_hash FROM patient_confirmation_receipt WHERE id = $1",
      [input.confirmationId],
    );
    expect(row.rows[0]?.encounter_idempotency_key_hash).toBeNull();
  });
  it("serializes concurrent issuance of one original key", async () => {
    const input = issueInput();
    const receipts = await Promise.all([
      issue(input),
      issue({ ...input, confirmationId: randomUUID() }),
    ]);
    expect(receipts[0]?.id).toBe(receipts[1]?.id);
  });
  it("rejects concurrent same encounter key for different patients", async () => {
    const first = issueInput();
    const second = issueInput();
    await Promise.all([issue(first), issue(second)]);
    const key = randomUUID();
    const outcomes = await Promise.allSettled(
      [first, second].map((input) =>
        gate.withAuditTransaction(async (g, a) => {
          const binding = { ...input, encounterIdempotencyKey: key };
          await g.bindToEncounter(binding);
          await a.recordEncounterBinding({
            ...binding,
            actorRole: "DOCTOR",
            correlationId: randomUUID(),
          });
        }),
      ),
    );
    expect(outcomes.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(outcomes.filter((r) => r.status === "rejected")).toHaveLength(1);
  });
  it("rejects legacy unaudited receipts", async () => {
    const input = issueInput();
    await gate.issue(input);
    await expect(
      gate.bindToEncounter({ ...input, encounterIdempotencyKey: randomUUID() }),
    ).rejects.toMatchObject({ code: "PATIENT_CONFIRMATION_REQUIRED" });
  });
  it("retains original audited operation after receipt expiry", async () => {
    const input = issueInput();
    await issue(input);
    const binding = { ...input, encounterIdempotencyKey: randomUUID() };
    await gate.withAuditTransaction(async (g, a) => {
      await g.bindToEncounter(binding);
      await a.recordEncounterBinding({
        ...binding,
        actorRole: "DOCTOR",
        correlationId: randomUUID(),
      });
    });
    await database.query(
      "UPDATE patient_confirmation_receipt SET expires_at = '2000-01-01T00:00:00Z' WHERE id = $1",
      [input.confirmationId],
    );
    await expect(gate.readEncounterRequest(binding)).resolves.toEqual({
      encounterId: null,
    });
    await expect(gate.bindToEncounter(binding)).resolves.toBeUndefined();
    await expect(
      gate.bindToEncounter({
        ...binding,
        encounterIdempotencyKey: randomUUID(),
      }),
    ).rejects.toMatchObject({ code: "PATIENT_CONFIRMATION_REQUIRED" });
  });
});
