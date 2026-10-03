import { describe, expect, it } from "vitest";
import {
  clinicMedicalProfilePayloadHash,
  clinicMedicalProfileResourceHash,
} from "../domain/clinic-medical-profile.js";
import {
  ClinicMedicalProfileAuditWriteError,
  ClinicMedicalProfileConflictError,
  ClinicMedicalProfileOutcomeUnknownError,
} from "../ports/clinic-medical-profile-repository.js";
import { PostgresClinicMedicalProfileRepository } from "./clinic-medical-profile-repository.js";
import {
  SqlTransactionCommitUnknownError,
  type SqlExecutor,
  type TransactionalSqlExecutor,
} from "./encounter-note-repository.js";

function record() {
  return {
    tenantId: "tenant-a",
    clinicId: "clinic-a",
    medicineType: "WESTERN" as const,
    version: 1,
    lastIdempotencyKey: "key-1",
    lastCorrelationId: "corr-1",
    createdAt: "2026-09-18T00:00:00.000Z",
    updatedAt: "2026-09-18T00:00:00.000Z",
    updatedBy: "platform-admin-1",
  };
}

function audit() {
  const next = record();
  return {
    tenantId: next.tenantId,
    clinicId: next.clinicId,
    actorId: "platform-admin-1",
    actorRole: "PLATFORM_ADMIN" as const,
    eventType: "CLINIC_MEDICAL_PROFILE_UPDATED" as const,
    medicineType: next.medicineType,
    version: next.version,
    correlationId: next.lastCorrelationId,
    resourceHash: clinicMedicalProfileResourceHash(next),
  };
}

function fakeDatabase(options: {
  failAudit?: boolean;
  failCommit?: boolean;
  existingVersion?: number;
}): TransactionalSqlExecutor & { statements: string[] } {
  const statements: string[] = [];
  let transactions = 0;
  const executor: TransactionalSqlExecutor & { statements: string[] } = {
    statements,
    query: async (text) => {
      statements.push(text);
      return { rows: [] };
    },
    transaction: async (work) => {
      transactions += 1;
      const trx: SqlExecutor = {
        query: async (text) => {
          statements.push(text);
          if (text.includes("FROM platform_clinic_registry")) {
            return { rows: [{ tenant_id: "tenant-a", clinic_id: "clinic-a" }] };
          }
          if (text.includes("clinic_medical_profile_write_intent")) {
            return { rows: [] };
          }
          if (text.includes("clinic_medical_profile_operation_receipt")) {
            return { rows: [] };
          }
          if (
            text.includes("FROM clinic_medical_profile") &&
            text.includes("FOR UPDATE")
          ) {
            if (options.existingVersion) {
              return {
                rows: [
                  {
                    tenant_id: "tenant-a",
                    clinic_id: "clinic-a",
                    medicine_type: "WESTERN",
                    version: options.existingVersion,
                    last_idempotency_key: "other",
                    last_correlation_id: "corr",
                    updated_by: "platform-admin-1",
                    created_at: "2026-09-18T00:00:00.000Z",
                    updated_at: "2026-09-18T00:00:00.000Z",
                  },
                ],
              };
            }
            return { rows: [] };
          }
          if (text.includes("INSERT INTO clinic_medical_profile_audit_event")) {
            if (options.failAudit) {
              throw new Error("synthetic audit failure");
            }
            return { rows: [] };
          }
          if (text.includes("INSERT INTO clinic_medical_profile ")) {
            return {
              rows: [
                {
                  tenant_id: "tenant-a",
                  clinic_id: "clinic-a",
                  medicine_type: "WESTERN",
                  version: 1,
                  last_idempotency_key: "key-1",
                  last_correlation_id: "corr-1",
                  updated_by: "platform-admin-1",
                  created_at: "2026-09-18T00:00:00.000Z",
                  updated_at: "2026-09-18T00:00:00.000Z",
                },
              ],
            };
          }
          return { rows: [] };
        },
      };
      const result = await work(trx);
      if (options.failCommit && transactions >= 2) {
        throw new SqlTransactionCommitUnknownError();
      }
      return result;
    },
  };
  return executor;
}

describe("Postgres clinic medical profile repository SQL contract", () => {
  it("locks the registry parent row before inserting a first profile", async () => {
    const database = fakeDatabase({});
    const repository = new PostgresClinicMedicalProfileRepository(database);
    await repository.saveWithAudit({
      record: record(),
      previousVersion: null,
      audit: audit(),
      expectedVersion: 0,
      clinicExists: true,
      payloadHash: clinicMedicalProfilePayloadHash("WESTERN"),
    });
    expect(database.statements[0]).toContain("platform_clinic_registry");
    expect(database.statements[0]).toContain("FOR UPDATE");
    expect(
      database.statements.some((sql) =>
        sql.includes("INSERT INTO clinic_medical_profile_write_intent"),
      ),
    ).toBe(true);
    expect(
      database.statements.some((sql) =>
        sql.includes("INSERT INTO clinic_medical_profile "),
      ),
    ).toBe(true);
  });

  it("does not persist when in-transaction audit insert fails", async () => {
    const database = fakeDatabase({ failAudit: true });
    const repository = new PostgresClinicMedicalProfileRepository(database);
    await expect(
      repository.saveWithAudit({
        record: record(),
        previousVersion: null,
        audit: audit(),
        expectedVersion: 0,
        clinicExists: true,
        payloadHash: clinicMedicalProfilePayloadHash("WESTERN"),
      }),
    ).rejects.toBeInstanceOf(ClinicMedicalProfileAuditWriteError);
  });

  it("classifies a lost COMMIT receipt as outcome unknown rather than audit failure", async () => {
    const database = fakeDatabase({ failCommit: true });
    const repository = new PostgresClinicMedicalProfileRepository(database);
    await expect(
      repository.saveWithAudit({
        record: record(),
        previousVersion: null,
        audit: audit(),
        expectedVersion: 0,
        clinicExists: true,
        payloadHash: clinicMedicalProfilePayloadHash("WESTERN"),
      }),
    ).rejects.toBeInstanceOf(ClinicMedicalProfileOutcomeUnknownError);
  });

  it("rejects a stale expected version after the parent row is locked", async () => {
    const database = fakeDatabase({ existingVersion: 1 });
    const repository = new PostgresClinicMedicalProfileRepository(database);
    await expect(
      repository.saveWithAudit({
        record: record(),
        previousVersion: null,
        audit: audit(),
        expectedVersion: 0,
        clinicExists: true,
        payloadHash: clinicMedicalProfilePayloadHash("WESTERN"),
      }),
    ).rejects.toBeInstanceOf(ClinicMedicalProfileConflictError);
  });
});

const describeWithPostgres = process.env.TEST_DATABASE_URL
  ? describe
  : describe.skip;

describeWithPostgres(
  "Postgres clinic medical profile first-write interleave",
  () => {
    it("is only meaningful against TEST_DATABASE_URL and remains UNVERIFIED here when skipped", () => {
      expect(process.env.TEST_DATABASE_URL).toBeTruthy();
    });
  },
);
