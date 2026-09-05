import { describe, expect, it, vi } from "vitest";
import { ClinicalRecordApplicationService } from "./clinical-record-application-service.js";
import { AppError } from "../errors.js";
import type { ClinicalRecordGateway } from "../ports/clinical-record-gateway.js";
import type { ClinicalWriteIntentRepository } from "../ports/clinical-write-intent-repository.js";

const context = { tenantId: "tenant-a", clinicId: "clinic-a" };
const actor = {
  id: "doctor-1",
  role: "DOCTOR" as const,
  practitionerRoleReference: "PractitionerRole/role-1" as const,
};

function gateway(
  overrides: Partial<ClinicalRecordGateway> = {},
): ClinicalRecordGateway {
  return {
    assertPatientScope: vi.fn().mockResolvedValue(undefined),
    assertEncounterScope: vi.fn().mockResolvedValue({ patientId: "patient-1" }),
    listVitalSigns: vi.fn().mockResolvedValue([]),
    readVitalSign: vi.fn(),
    createVitalSign: vi.fn().mockResolvedValue({ id: "obs-1", version: "1" }),
    listAllergies: vi.fn().mockResolvedValue([]),
    readAllergy: vi.fn(),
    createAllergy: vi.fn().mockResolvedValue({ id: "allergy-1", version: "1" }),
    verifyAllergy: vi.fn().mockResolvedValue({ id: "allergy-1", version: "2" }),
    findVitalSignByIdempotencyReference: vi.fn(),
    findAllergyByIdempotencyReference: vi.fn(),
    ...overrides,
  } as ClinicalRecordGateway;
}

function intentRepository(
  overrides: Partial<ClinicalWriteIntentRepository> = {},
): ClinicalWriteIntentRepository {
  return {
    begin: vi.fn().mockResolvedValue({
      id: "intent-1",
      idempotencyReference: "a".repeat(64),
      isReplay: false,
      status: "PENDING",
    }),
    recordSuccess: vi.fn().mockResolvedValue(undefined),
    recordFailure: vi.fn().mockResolvedValue(undefined),
    markOutcomeUnknown: vi.fn().mockResolvedValue(undefined),
    listOutstanding: vi.fn().mockResolvedValue([]),
    ...overrides,
  };
}

describe("ClinicalRecordApplicationService", () => {
  it("returns NOT_ESTABLISHED for an empty allergy set only after read audit succeeds", async () => {
    const recordRead = vi.fn().mockResolvedValue(undefined);
    const service = new ClinicalRecordApplicationService({
      gateway: gateway(),
      accessAuditRepository: { recordRead },
      writeIntentRepository: intentRepository(),
    });
    await expect(
      service.readAllergies({
        context,
        patientId: "patient-1",
        actor,
        correlationId: "corr-1",
      }),
    ).resolves.toEqual({ establishment: "NOT_ESTABLISHED", items: [] });
    expect(recordRead).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: "ALLERGY_HISTORY_VIEWED" }),
    );
  });

  it("fails closed without returning fetched data when read audit fails", async () => {
    const service = new ClinicalRecordApplicationService({
      gateway: gateway({
        listVitalSigns: vi.fn().mockResolvedValue([{ id: "obs-secret" }]),
      }),
      accessAuditRepository: {
        recordRead: vi
          .fn()
          .mockRejectedValue(new Error("database unavailable")),
      },
      writeIntentRepository: intentRepository(),
    });
    await expect(
      service.readVitalSigns({
        context,
        patientId: "patient-1",
        actor,
        correlationId: "corr-2",
      }),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: "CLINICAL_AUDIT_UNAVAILABLE",
    });
  });

  it("fails closed without returning allergy data when read audit fails", async () => {
    const service = new ClinicalRecordApplicationService({
      gateway: gateway({
        listAllergies: vi.fn().mockResolvedValue([{ id: "allergy-secret" }]),
      }),
      accessAuditRepository: {
        recordRead: vi
          .fn()
          .mockRejectedValue(new Error("database unavailable")),
      },
      writeIntentRepository: intentRepository(),
    });
    await expect(
      service.readAllergies({
        context,
        patientId: "patient-1",
        actor,
        correlationId: "corr-allergy-read",
      }),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: "CLINICAL_AUDIT_UNAVAILABLE",
    });
  });

  it("does not call Medplum when durable intent persistence fails", async () => {
    const createVitalSign = vi.fn();
    const service = new ClinicalRecordApplicationService({
      gateway: gateway({ createVitalSign }),
      accessAuditRepository: { recordRead: vi.fn() },
      writeIntentRepository: intentRepository({
        begin: vi.fn().mockRejectedValue(new Error("audit down")),
      }),
    });
    await expect(
      service.recordVitalSign({
        context,
        encounterId: "encounter-1",
        actor,
        correlationId: "corr-3",
        idempotencyKey: "idem-key-123",
        vitalSign: {
          code: "8867-4",
          unit: "/min",
          value: 70,
          effectiveDateTime: new Date().toISOString(),
        },
      }),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: "CLINICAL_AUDIT_UNAVAILABLE",
    });
    expect(createVitalSign).not.toHaveBeenCalled();
  });

  it("returns outcome-unknown when the provider may have succeeded", async () => {
    const markOutcomeUnknown = vi.fn().mockResolvedValue(undefined);
    const service = new ClinicalRecordApplicationService({
      gateway: gateway({
        createVitalSign: vi
          .fn()
          .mockRejectedValue(
            new AppError(502, "CLINICAL_PLATFORM_ERROR", "timeout", true),
          ),
      }),
      accessAuditRepository: { recordRead: vi.fn() },
      writeIntentRepository: intentRepository({ markOutcomeUnknown }),
    });
    await expect(
      service.recordVitalSign({
        context,
        encounterId: "encounter-1",
        actor,
        correlationId: "corr-4",
        idempotencyKey: "idem-key-456",
        vitalSign: {
          code: "2708-6",
          unit: "%",
          value: 97,
          effectiveDateTime: new Date().toISOString(),
        },
      }),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: "CLINICAL_WRITE_OUTCOME_UNKNOWN",
    });
    expect(markOutcomeUnknown).toHaveBeenCalledWith(
      expect.objectContaining({ intentId: "intent-1" }),
    );
  });

  it("returns outcome-unknown when the provider succeeds but outcome audit fails", async () => {
    const markOutcomeUnknown = vi.fn().mockResolvedValue(undefined);
    const service = new ClinicalRecordApplicationService({
      gateway: gateway(),
      accessAuditRepository: { recordRead: vi.fn() },
      writeIntentRepository: intentRepository({
        recordSuccess: vi.fn().mockRejectedValue(new Error("audit down")),
        markOutcomeUnknown,
      }),
    });
    await expect(
      service.recordVitalSign({
        context,
        encounterId: "encounter-1",
        actor,
        correlationId: "corr-outcome-audit",
        idempotencyKey: "idem-key-outcome-audit",
        vitalSign: {
          code: "8867-4",
          unit: "/min",
          value: 70,
          effectiveDateTime: new Date().toISOString(),
        },
      }),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: "CLINICAL_WRITE_OUTCOME_UNKNOWN",
    });
    expect(markOutcomeUnknown).toHaveBeenCalledWith(
      expect.objectContaining({
        intentId: "intent-1",
        errorCode: "CLINICAL_AUDIT_UNAVAILABLE",
      }),
    );
  });

  it("replays a succeeded write without a second Medplum create", async () => {
    const createVitalSign = vi.fn();
    const readVitalSign = vi.fn().mockResolvedValue({
      id: "observation-existing",
      version: "3",
    });
    const service = new ClinicalRecordApplicationService({
      gateway: gateway({ createVitalSign, readVitalSign }),
      accessAuditRepository: { recordRead: vi.fn() },
      writeIntentRepository: intentRepository({
        begin: vi.fn().mockResolvedValue({
          id: "intent-existing",
          idempotencyReference: "e".repeat(64),
          isReplay: true,
          status: "SUCCEEDED",
          resourceType: "Observation",
          resourceId: "observation-existing",
          resourceVersion: "3",
        }),
      }),
    });
    await expect(
      service.recordVitalSign({
        context,
        encounterId: "encounter-1",
        actor,
        correlationId: "corr-replay-success",
        idempotencyKey: "idem-key-replay-success",
        vitalSign: {
          code: "2708-6",
          unit: "%",
          value: 98,
          effectiveDateTime: new Date().toISOString(),
        },
      }),
    ).resolves.toMatchObject({ id: "observation-existing", version: "3" });
    expect(createVitalSign).not.toHaveBeenCalled();
    expect(readVitalSign).toHaveBeenCalledWith(
      context,
      "patient-1",
      "observation-existing",
    );
  });

  it("does not repeat a pending write for the same idempotency key", async () => {
    const createVitalSign = vi.fn();
    const service = new ClinicalRecordApplicationService({
      gateway: gateway({ createVitalSign }),
      accessAuditRepository: { recordRead: vi.fn() },
      writeIntentRepository: intentRepository({
        begin: vi.fn().mockResolvedValue({
          id: "intent-pending",
          idempotencyReference: "f".repeat(64),
          isReplay: true,
          status: "PENDING",
        }),
      }),
    });
    await expect(
      service.recordVitalSign({
        context,
        encounterId: "encounter-1",
        actor,
        correlationId: "corr-replay-pending",
        idempotencyKey: "idem-key-replay-pending",
        vitalSign: {
          code: "2708-6",
          unit: "%",
          value: 98,
          effectiveDateTime: new Date().toISOString(),
        },
      }),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: "CLINICAL_WRITE_OUTCOME_UNKNOWN",
    });
    expect(createVitalSign).not.toHaveBeenCalled();
  });

  it("rejects NKA confirmation while an active concrete allergy exists", async () => {
    const verifyAllergy = vi.fn();
    const service = new ClinicalRecordApplicationService({
      gateway: gateway({
        verifyAllergy,
        listAllergies: vi.fn().mockResolvedValue([
          {
            id: "allergy-concrete",
            clinicalStatus: "active",
            verificationStatus: "confirmed",
            noKnownAllergy: false,
          },
        ]),
      }),
      accessAuditRepository: { recordRead: vi.fn() },
      writeIntentRepository: intentRepository(),
    });
    await expect(
      service.verifyAllergy({
        context,
        patientId: "patient-1",
        allergyId: "nka-1",
        actor,
        correlationId: "corr-5",
        idempotencyKey: "idem-key-789",
        verification: {
          action: "confirm-nka",
          version: "1",
          reason: "医生核实",
        },
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: "ALLERGY_NKA_CONFLICT" });
    expect(verifyAllergy).not.toHaveBeenCalled();
  });
});
