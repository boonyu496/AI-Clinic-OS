import { describe, expect, it, vi } from "vitest";
import type { TransactionalSqlExecutor } from "./encounter-note-repository.js";
import { PostgresClinicalWriteIntentRepository } from "./clinical-write-intent-repository.js";

function databaseWith(
  query: TransactionalSqlExecutor["query"],
): TransactionalSqlExecutor {
  return {
    query,
    transaction: async (work) => work({ query }),
  };
}

const input = {
  context: { tenantId: "tenant-a", clinicId: "clinic-a" },
  operation: "VITAL_SIGN_RECORD" as const,
  patientId: "patient-1",
  encounterId: "encounter-1",
  actorId: "doctor-1",
  actorRole: "DOCTOR",
  correlationId: "corr-1",
  idempotencyKey: "raw-idempotency-key",
  payloadHash: "b".repeat(64),
};

describe("PostgresClinicalWriteIntentRepository", () => {
  it("durably writes an intent and append-only audit using hashes, not clinical content or the raw key", async () => {
    const calls: Array<{ sql: string; values: readonly unknown[] }> = [];
    const query: TransactionalSqlExecutor["query"] = vi.fn(
      async (sql: string, values: readonly unknown[]) => {
        calls.push({ sql, values });
        return {
          rows: sql.includes("INSERT INTO clinical_write_intent")
            ? [{ id: "intent-new" }]
            : [],
        };
      },
    );
    const repository = new PostgresClinicalWriteIntentRepository(
      databaseWith(query),
    );
    const intent = await repository.begin(input);
    expect(intent).toMatchObject({
      status: "PENDING",
      isReplay: false,
      idempotencyReference: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
    expect(
      calls.some((call) => call.sql.includes("clinical_write_intent")),
    ).toBe(true);
    expect(
      calls.some((call) =>
        call.values.some((value) => value === input.idempotencyKey),
      ),
    ).toBe(false);
    expect(
      calls.some((call) =>
        call.values.some(
          (value) => value === "patient reports penicillin rash",
        ),
      ),
    ).toBe(false);
  });

  it("rejects reuse of the same idempotency key with a different payload hash", async () => {
    const query: TransactionalSqlExecutor["query"] = vi.fn(async () => ({
      rows: [
        {
          id: "intent-existing",
          idempotency_reference: "a".repeat(64),
          payload_hash: "c".repeat(64),
          status: "SUCCEEDED",
          resource_type: "Observation",
          resource_id: "observation-1",
          resource_version: "1",
          last_error_code: null,
        },
      ],
    })) as TransactionalSqlExecutor["query"];
    const repository = new PostgresClinicalWriteIntentRepository(
      databaseWith(query),
    );
    await expect(repository.begin(input)).rejects.toMatchObject({
      statusCode: 409,
      code: "IDEMPOTENCY_KEY_REUSED",
    });
  });

  it("records Encounter completion with its own intent event type", async () => {
    const calls: Array<{ sql: string; values: readonly unknown[] }> = [];
    const query: TransactionalSqlExecutor["query"] = vi.fn(
      async (sql: string, values: readonly unknown[]) => {
        calls.push({ sql, values });
        return {
          rows: sql.includes("INSERT INTO clinical_write_intent")
            ? [{ id: "intent-encounter" }]
            : [],
        };
      },
    );
    const repository = new PostgresClinicalWriteIntentRepository(
      databaseWith(query),
    );
    await repository.begin({ ...input, operation: "ENCOUNTER_COMPLETE" });
    expect(
      calls.some((call) =>
        call.values.includes("ENCOUNTER_COMPLETION_WRITE_INTENT"),
      ),
    ).toBe(true);
  });

  it("lists only pending or unknown writes for bounded reconciliation", async () => {
    const query: TransactionalSqlExecutor["query"] = vi.fn(async () => ({
      rows: [
        {
          id: "intent-1",
          tenant_id: "tenant-a",
          clinic_id: "clinic-a",
          operation: "ALLERGY_VERIFY",
          patient_id: "patient-1",
          idempotency_reference: "d".repeat(64),
        },
      ],
    })) as TransactionalSqlExecutor["query"];
    const repository = new PostgresClinicalWriteIntentRepository(
      databaseWith(query),
    );
    await expect(repository.listOutstanding(25)).resolves.toEqual([
      {
        intentId: "intent-1",
        context: { tenantId: "tenant-a", clinicId: "clinic-a" },
        operation: "ALLERGY_VERIFY",
        patientId: "patient-1",
        idempotencyReference: "d".repeat(64),
      },
    ]);
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("OUTCOME_UNKNOWN"),
      [25],
    );
  });
});
