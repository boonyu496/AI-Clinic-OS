import { describe, expect, it } from "vitest";
import { clinicMedicalProfileResourceHash } from "../../domain/clinic-medical-profile.js";
import { InMemoryClinicMedicalProfileRepository } from "./in-memory-clinic-medical-profile-repository.js";
import {
  ClinicMedicalProfileAuditWriteError,
  ClinicMedicalProfileClinicMissingError,
  ClinicMedicalProfileConflictError,
} from "../../ports/clinic-medical-profile-repository.js";

function record(overrides: { version?: number; key?: string } = {}) {
  return {
    tenantId: "tenant-a",
    clinicId: "clinic-a",
    medicineType: "WESTERN" as const,
    version: overrides.version ?? 1,
    lastIdempotencyKey: overrides.key ?? "key-1",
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

describe("in-memory clinic medical profile repository", () => {
  it("creates, replays the same idempotency key, and rejects stale versions", async () => {
    const repository = new InMemoryClinicMedicalProfileRepository();
    const created = await repository.saveWithAudit({
      record: record(),
      previousVersion: null,
      audit: audit(),
      expectedVersion: 0,
      clinicExists: true,
    });
    expect(created.medicineType).toBe("WESTERN");
    const replayed = await repository.saveWithAudit({
      record: record({ key: "key-1" }),
      previousVersion: 0,
      audit: audit(),
      expectedVersion: 0,
      clinicExists: true,
    });
    expect(replayed.version).toBe(1);
    await expect(
      repository.saveWithAudit({
        record: record({ version: 2, key: "key-2" }),
        previousVersion: 1,
        audit: { ...audit(), version: 2 },
        expectedVersion: 0,
        clinicExists: true,
      }),
    ).rejects.toBeInstanceOf(ClinicMedicalProfileConflictError);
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
      }),
    ).rejects.toBeInstanceOf(ClinicMedicalProfileAuditWriteError);
    expect(await repository.find({ tenantId: "tenant-a", clinicId: "clinic-a" })).toBeNull();
  });
});
