import { describe, expect, it } from "vitest";
import {
  clinicMedicalProfilePayloadHash,
  clinicMedicalProfileResourceHash,
} from "../../domain/clinic-medical-profile.js";
import { InMemoryClinicMedicalProfileRepository } from "./in-memory-clinic-medical-profile-repository.js";
import {
  ClinicMedicalProfileAuditWriteError,
  ClinicMedicalProfileClinicMissingError,
  ClinicMedicalProfileIdempotencyConflictError,
  ClinicMedicalProfileIntentUnavailableError,
  ClinicMedicalProfileOutcomeUnknownError,
  ClinicMedicalProfileWritePendingError,
} from "../../ports/clinic-medical-profile-repository.js";

function record(
  overrides: {
    version?: number;
    key?: string;
    medicineType?: "WESTERN" | "TCM";
  } = {},
) {
  return {
    tenantId: "tenant-a",
    clinicId: "clinic-a",
    medicineType: overrides.medicineType ?? ("WESTERN" as const),
    version: overrides.version ?? 1,
    lastIdempotencyKey: overrides.key ?? "key-1",
    lastCorrelationId: "corr-1",
    createdAt: "2026-09-18T00:00:00.000Z",
    updatedAt: "2026-09-18T00:00:00.000Z",
    updatedBy: "platform-admin-1",
  };
}

function audit(next = record()) {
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

describe("in-memory clinic medical profile repository", () => {
  it("creates, replays the original key after a later write, and rejects a different payload", async () => {
    const repository = new InMemoryClinicMedicalProfileRepository();
    const created = await repository.saveWithAudit({
      record: record(),
      previousVersion: null,
      audit: audit(),
      expectedVersion: 0,
      clinicExists: true,
      payloadHash: clinicMedicalProfilePayloadHash("WESTERN"),
    });
    expect(created.medicineType).toBe("WESTERN");
    const updated = record({ version: 2, key: "key-2", medicineType: "TCM" });
    await repository.saveWithAudit({
      record: updated,
      previousVersion: 1,
      audit: audit(updated),
      expectedVersion: 1,
      clinicExists: true,
      payloadHash: clinicMedicalProfilePayloadHash("TCM"),
    });
    expect(repository.audits).toHaveLength(2);
    const replayed = await repository.saveWithAudit({
      record: record({ version: 3, key: "key-1" }),
      previousVersion: 2,
      audit: audit(record({ version: 3, key: "key-1" })),
      expectedVersion: 2,
      clinicExists: true,
      payloadHash: clinicMedicalProfilePayloadHash("WESTERN"),
    });
    expect(replayed.version).toBe(1);
    expect(replayed.medicineType).toBe("WESTERN");
    expect(repository.audits).toHaveLength(2);
    await expect(
      repository.saveWithAudit({
        record: record({ version: 3, key: "key-1", medicineType: "TCM" }),
        previousVersion: 2,
        audit: audit(record({ version: 3, key: "key-1", medicineType: "TCM" })),
        expectedVersion: 2,
        clinicExists: true,
        payloadHash: clinicMedicalProfilePayloadHash("TCM"),
      }),
    ).rejects.toBeInstanceOf(ClinicMedicalProfileIdempotencyConflictError);
  });

  it("does not persist when the clinic is missing or audit cannot be written", async () => {
    const repository = new InMemoryClinicMedicalProfileRepository();
    await expect(
      repository.saveWithAudit({
        record: record(),
        previousVersion: null,
        audit: audit(),
        expectedVersion: 0,
        clinicExists: false,
        payloadHash: clinicMedicalProfilePayloadHash("WESTERN"),
      }),
    ).rejects.toBeInstanceOf(ClinicMedicalProfileClinicMissingError);
    repository.failAudit = true;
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
    expect(
      await repository.find({ tenantId: "tenant-a", clinicId: "clinic-a" }),
    ).toBeNull();
  });

  it("classifies an unknown commit as outcome unknown and keeps the original key", async () => {
    const repository = new InMemoryClinicMedicalProfileRepository();
    repository.failCommitAfterWrite = true;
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
    const receipt = await repository.findReceipt({
      scope: { tenantId: "tenant-a", clinicId: "clinic-a" },
      actorId: "platform-admin-1",
      idempotencyKey: "key-1",
    });
    expect(receipt?.status).toBe("SUCCEEDED");
    repository.failCommitAfterWrite = false;
    const replayed = await repository.saveWithAudit({
      record: record({ version: 2, key: "key-1" }),
      previousVersion: 1,
      audit: audit(record({ version: 2, key: "key-1" })),
      expectedVersion: 0,
      clinicExists: true,
      payloadHash: clinicMedicalProfilePayloadHash("WESTERN"),
    });
    expect(replayed.version).toBe(1);
    await expect(
      repository.saveWithAudit({
        record: record({ version: 2, key: "key-2" }),
        previousVersion: 1,
        audit: audit(record({ version: 2, key: "key-2" })),
        expectedVersion: 1,
        clinicExists: true,
        payloadHash: clinicMedicalProfilePayloadHash("WESTERN"),
      }),
    ).rejects.toBeInstanceOf(ClinicMedicalProfileWritePendingError);
  });

  it("keeps a clinic-scope gate when the unknown receipt insert is swallowed", async () => {
    const repository = new InMemoryClinicMedicalProfileRepository();
    repository.persistUnknownWithoutWrite = true;
    repository.failRememberUnknown = true;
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
    expect(
      await repository.findPendingWrite({
        tenantId: "tenant-a",
        clinicId: "clinic-a",
      }),
    ).toMatchObject({ status: "IN_PROGRESS", idempotencyKey: "key-1" });
    await expect(
      repository.saveWithAudit({
        record: record({ key: "key-2", medicineType: "TCM" }),
        previousVersion: null,
        audit: { ...audit(), actorId: "platform-admin-2" },
        expectedVersion: 0,
        clinicExists: true,
        payloadHash: clinicMedicalProfilePayloadHash("TCM"),
      }),
    ).rejects.toBeInstanceOf(ClinicMedicalProfileWritePendingError);
    repository.failIntentInsert = true;
    const other = new InMemoryClinicMedicalProfileRepository();
    other.failIntentInsert = true;
    await expect(
      other.saveWithAudit({
        record: record(),
        previousVersion: null,
        audit: audit(),
        expectedVersion: 0,
        clinicExists: true,
        payloadHash: clinicMedicalProfilePayloadHash("WESTERN"),
      }),
    ).rejects.toBeInstanceOf(ClinicMedicalProfileIntentUnavailableError);
    expect(
      await other.find({ tenantId: "tenant-a", clinicId: "clinic-a" }),
    ).toBeNull();
  });
});
