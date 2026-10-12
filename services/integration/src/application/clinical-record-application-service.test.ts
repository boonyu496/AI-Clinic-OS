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
    assertCareRelationship: vi.fn().mockResolvedValue(undefined),
    listVitalSigns: vi.fn().mockResolvedValue([]),
    readVitalSign: vi.fn(),
    createVitalSign: vi.fn().mockResolvedValue({ id: "obs-1", version: "1" }),
    correctVitalSign: vi.fn().mockResolvedValue({ id: "obs-1", version: "2" }),
    listAllergies: vi.fn().mockResolvedValue([]),
    listConditions: vi.fn().mockResolvedValue([]),
    readAllergy: vi.fn(),
    createAllergy: vi.fn().mockResolvedValue({ id: "allergy-1", version: "1" }),
    verifyAllergy: vi.fn().mockResolvedValue({ id: "allergy-1", version: "2" }),
    correctAllergy: vi
      .fn()
      .mockResolvedValue({ id: "allergy-1", version: "2" }),
    findVitalSignByIdempotencyReference: vi.fn(),
    findConditionByIdempotencyReference: vi.fn(),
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
        careEncounterId: "encounter-1",
        actor,
        correlationId: "corr-1",
      }),
    ).resolves.toEqual({ establishment: "NOT_ESTABLISHED", items: [] });
    expect(recordRead).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "ALLERGY_HISTORY_VIEWED",
        encounterId: "encounter-1",
      }),
    );
  });

  it("projects empty clinical history as NO_CONFIRMED_RECORD after audit succeeds", async () => {
    const recordRead = vi.fn().mockResolvedValue(undefined);
    const assertEncounterScope = vi
      .fn()
      .mockResolvedValue({ patientId: "patient-1" });
    const service = new ClinicalRecordApplicationService({
      gateway: gateway({ assertEncounterScope }),
      accessAuditRepository: { recordRead },
      writeIntentRepository: intentRepository(),
    });
    await expect(
      service.readClinicalHistory({
        context,
        encounterId: "encounter-1",
        actor,
        correlationId: "corr-history",
      }),
    ).resolves.toMatchObject({
      patientId: "patient-1",
      encounterId: "encounter-1",
      overallAvailability: "NO_CONFIRMED_RECORD",
      allergies: { availability: "NO_CONFIRMED_RECORD", items: [] },
    });
    expect(assertEncounterScope).toHaveBeenCalledWith(context, "encounter-1");
    expect(recordRead).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "CLINICAL_HISTORY_VIEWED",
        patientId: "patient-1",
        encounterId: "encounter-1",
        resourceIds: [],
      }),
    );
  });

  it("fails closed with CLINICAL_PLATFORM_UNAVAILABLE when every history section is unavailable", async () => {
    const recordRead = vi.fn().mockResolvedValue(undefined);
    const service = new ClinicalRecordApplicationService({
      gateway: gateway({
        listVitalSigns: vi
          .fn()
          .mockRejectedValue(
            new AppError(502, "CLINICAL_PLATFORM_ERROR", "timeout", true),
          ),
        listAllergies: vi
          .fn()
          .mockRejectedValue(
            new AppError(502, "CLINICAL_PLATFORM_ERROR", "timeout", true),
          ),
        listConditions: vi
          .fn()
          .mockRejectedValue(
            new AppError(502, "CLINICAL_PLATFORM_ERROR", "timeout", true),
          ),
      }),
      accessAuditRepository: { recordRead },
      writeIntentRepository: intentRepository(),
    });
    await expect(
      service.readClinicalHistory({
        context,
        encounterId: "encounter-1",
        actor,
        correlationId: "corr-history-platform",
      }),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: "CLINICAL_PLATFORM_UNAVAILABLE",
    });
    expect(recordRead).not.toHaveBeenCalled();
  });

  it("fails closed without returning clinical history when read audit fails", async () => {
    const service = new ClinicalRecordApplicationService({
      gateway: gateway({
        listAllergies: vi.fn().mockResolvedValue([
          {
            id: "allergy-secret",
            version: "1",
            verificationStatus: "confirmed",
            clinicalStatus: "active",
            code: [{ system: "http://snomed.info/sct", code: "227493005" }],
            recordedDate: "2026-09-05T09:00:00.000Z",
            recorderReference: "PractitionerRole/role-1",
            noKnownAllergy: false,
          },
        ]),
      }),
      accessAuditRepository: {
        recordRead: vi
          .fn()
          .mockRejectedValue(new Error("database unavailable")),
      },
      writeIntentRepository: intentRepository(),
    });
    await expect(
      service.readClinicalHistory({
        context,
        encounterId: "encounter-1",
        actor,
        correlationId: "corr-history-audit",
      }),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: "CLINICAL_AUDIT_UNAVAILABLE",
    });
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
        careEncounterId: "encounter-1",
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
        careEncounterId: "encounter-1",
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

  it("orchestrates vital sign correction through durable intent, gateway, and success audit", async () => {
    const begin = vi.fn().mockResolvedValue({
      id: "intent-vital-correct",
      idempotencyReference: "a".repeat(64),
      isReplay: false,
      status: "PENDING",
    });
    const recordSuccess = vi.fn().mockResolvedValue(undefined);
    const correctVitalSign = vi
      .fn()
      .mockResolvedValue({ id: "obs-1", version: "2" });
    const service = new ClinicalRecordApplicationService({
      gateway: gateway({
        readVitalSign: vi.fn().mockResolvedValue({
          id: "obs-1",
          version: "1",
          status: "final",
          code: "8310-5",
          value: 36.5,
          unit: "Cel",
          effectiveDateTime: "2026-09-05T10:00:00.000Z",
          performerReference: "PractitionerRole/role-1",
        }),
        correctVitalSign,
      }),
      accessAuditRepository: { recordRead: vi.fn() },
      writeIntentRepository: intentRepository({ begin, recordSuccess }),
    });

    const result = await service.correctVitalSign({
      context,
      patientId: "patient-1",
      observationId: "obs-1",
      careEncounterId: "encounter-1",
      expectedVersion: "1",
      actor,
      correlationId: "corr-vital-correct",
      idempotencyKey: "idem-correct-1",
      correction: {
        action: "AMEND",
        reasonCode: "DEVICE_ERROR",
        replacement: {
          code: "8310-5",
          value: 37.0,
          unit: "Cel",
          effectiveDateTime: "2026-09-05T10:01:00.000Z",
        },
      },
    });

    expect(result).toEqual({ id: "obs-1", version: "2" });
    expect(begin).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: "VITAL_SIGN_CORRECT",
        previousVersion: "1",
        reasonCode: "DEVICE_ERROR",
      }),
    );
    expect(recordSuccess).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "VITAL_SIGN_CORRECTED",
        resourceType: "Observation",
        resourceId: "obs-1",
        resourceVersion: "2",
      }),
    );
  });

  it("marks outcome unknown and throws 503 when provider times out during vital sign correction", async () => {
    const markOutcomeUnknown = vi.fn().mockResolvedValue(undefined);
    const service = new ClinicalRecordApplicationService({
      gateway: gateway({
        readVitalSign: vi.fn().mockResolvedValue({
          id: "obs-1",
          version: "1",
          status: "final",
          code: "8310-5",
          value: 36.5,
          unit: "Cel",
          effectiveDateTime: "2026-09-05T10:00:00.000Z",
          performerReference: "PractitionerRole/role-1",
        }),
        correctVitalSign: vi
          .fn()
          .mockRejectedValue(
            new AppError(
              504,
              "CLINICAL_PLATFORM_ERROR",
              "Gateway timeout",
              true,
            ),
          ),
      }),
      accessAuditRepository: { recordRead: vi.fn() },
      writeIntentRepository: intentRepository({ markOutcomeUnknown }),
    });

    await expect(
      service.correctVitalSign({
        context,
        patientId: "patient-1",
        observationId: "obs-1",
        careEncounterId: "encounter-1",
        expectedVersion: "1",
        actor,
        correlationId: "corr-timeout",
        idempotencyKey: "idem-timeout-1",
        correction: {
          action: "ENTERED_IN_ERROR",
          reasonCode: "DATA_ENTRY_ERROR",
        },
      }),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: "CLINICAL_WRITE_OUTCOME_UNKNOWN",
    });
    expect(markOutcomeUnknown).toHaveBeenCalled();
  });

  it("enforces state-aware qualification: denies nurse correcting confirmed allergy but allows unconfirmed", async () => {
    const nurseActor = {
      id: "nurse-1",
      role: "NURSE" as const,
      practitionerRoleReference: "PractitionerRole/nurse-role-1" as const,
    };
    const correctAllergy = vi
      .fn()
      .mockResolvedValue({ id: "allergy-1", version: "2" });
    const service = new ClinicalRecordApplicationService({
      gateway: gateway({
        readAllergy: vi.fn().mockResolvedValue({
          id: "allergy-1",
          version: "1",
          clinicalStatus: "active",
          verificationStatus: "confirmed",
          noKnownAllergy: false,
          code: [{ system: "http://snomed.info/sct", code: "227493005" }],
          recorderReference: "PractitionerRole/original-1",
          recordedDate: "2026-09-05T09:00:00.000Z",
        }),
        correctAllergy,
      }),
      accessAuditRepository: { recordRead: vi.fn() },
      writeIntentRepository: intentRepository(),
    });

    // Nurse cannot correct confirmed allergy
    await expect(
      service.correctAllergy({
        context,
        patientId: "patient-1",
        allergyId: "allergy-1",
        careEncounterId: "encounter-1",
        expectedVersion: "1",
        actor: nurseActor,
        correlationId: "corr-nurse-denied",
        idempotencyKey: "idem-nurse-1",
        correction: {
          action: "ENTERED_IN_ERROR",
          reasonCode: "DUPLICATE_RECORD",
        },
      }),
    ).rejects.toMatchObject({
      statusCode: 403,
      code: "CLINICAL_INSUFFICIENT_QUALIFICATION",
    });
    expect(correctAllergy).not.toHaveBeenCalled();

    // Doctor CAN correct confirmed allergy
    await expect(
      service.correctAllergy({
        context,
        patientId: "patient-1",
        allergyId: "allergy-1",
        careEncounterId: "encounter-1",
        expectedVersion: "1",
        actor,
        correlationId: "corr-doctor-allowed",
        idempotencyKey: "idem-doctor-1",
        correction: {
          action: "ENTERED_IN_ERROR",
          reasonCode: "DUPLICATE_RECORD",
        },
      }),
    ).resolves.toEqual({ id: "allergy-1", version: "2" });

    // Nurse CAN correct unconfirmed allergy
    const unconfirmedService = new ClinicalRecordApplicationService({
      gateway: gateway({
        readAllergy: vi.fn().mockResolvedValue({
          id: "allergy-2",
          version: "1",
          clinicalStatus: "active",
          verificationStatus: "unconfirmed",
          noKnownAllergy: false,
          code: [{ system: "http://snomed.info/sct", code: "227493005" }],
          recorderReference: "PractitionerRole/original-1",
          recordedDate: "2026-09-05T09:00:00.000Z",
        }),
        correctAllergy: vi
          .fn()
          .mockResolvedValue({ id: "allergy-2", version: "2" }),
      }),
      accessAuditRepository: { recordRead: vi.fn() },
      writeIntentRepository: intentRepository(),
    });

    await expect(
      unconfirmedService.correctAllergy({
        context,
        patientId: "patient-1",
        allergyId: "allergy-2",
        careEncounterId: "encounter-1",
        expectedVersion: "1",
        actor: nurseActor,
        correlationId: "corr-nurse-allowed",
        idempotencyKey: "idem-nurse-2",
        correction: {
          action: "ENTERED_IN_ERROR",
          reasonCode: "DATA_ENTRY_ERROR",
        },
      }),
    ).resolves.toEqual({ id: "allergy-2", version: "2" });
  });

  it("records a confirmed condition write as a Condition resource", async () => {
    const recordSuccess = vi.fn().mockResolvedValue(undefined);
    const service = new ClinicalRecordApplicationService({
      gateway: gateway({
        createCondition: vi.fn().mockResolvedValue({
          id: "condition-1",
          version: "1",
          encounterId: "encounter-1",
          clinicalStatus: "active",
          verificationStatus: "confirmed",
          code: [{ system: "http://hl7.org/fhir/sid/icd-10", code: "I10" }],
        }),
      }),
      accessAuditRepository: { recordRead: vi.fn() },
      writeIntentRepository: intentRepository({ recordSuccess }),
    });

    await service.confirmCondition({
      context,
      encounterId: "encounter-1",
      actor,
      correlationId: "corr-condition",
      idempotencyKey: "idem-condition",
      condition: {
        encounterId: "encounter-1",
        code: [{ system: "http://hl7.org/fhir/sid/icd-10", code: "I10" }],
        clinicalStatus: "active",
        verificationStatus: "confirmed",
      },
    });

    expect(recordSuccess).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "CONDITION_CONFIRMED",
        resourceType: "Condition",
      }),
    );
  });

  it("rejects a TCM diagnosis coding when the clinic is western", async () => {
    const createCondition = vi.fn();
    const service = new ClinicalRecordApplicationService({
      gateway: gateway({ createCondition }),
      accessAuditRepository: { recordRead: vi.fn() },
      writeIntentRepository: intentRepository(),
      clinicMedicalProfileRepository: {
        find: vi.fn().mockResolvedValue({
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          medicineType: "WESTERN",
          version: 1,
          lastIdempotencyKey: "key-1",
          lastCorrelationId: "corr-1",
          createdAt: "2026-09-18T00:00:00.000Z",
          updatedAt: "2026-09-18T00:00:00.000Z",
          updatedBy: "platform-admin-1",
        }),
        saveWithAudit: vi.fn(),
        findReceipt: vi.fn(),
      },
    });

    await expect(
      service.confirmCondition({
        context,
        encounterId: "encounter-1",
        actor,
        correlationId: "corr-condition-tcm",
        idempotencyKey: "idem-condition-tcm",
        condition: {
          encounterId: "encounter-1",
          code: [
            {
              system: "urn:cn:gb-t-15657:2021",
              code: "SYN-TCM-COLD",
            },
          ],
          clinicalStatus: "active",
          verificationStatus: "confirmed",
        },
      }),
    ).rejects.toMatchObject({ code: "DIAGNOSIS_SYSTEM_NOT_ENABLED" });
    expect(createCondition).not.toHaveBeenCalled();
  });

  it("rejects synthetic GB/T codes even when the clinic enables that system", async () => {
    const createCondition = vi.fn();
    const service = new ClinicalRecordApplicationService({
      gateway: gateway({ createCondition }),
      accessAuditRepository: { recordRead: vi.fn() },
      writeIntentRepository: intentRepository(),
      clinicMedicalProfileRepository: {
        find: vi.fn().mockResolvedValue({
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          medicineType: "TCM",
          version: 1,
          lastIdempotencyKey: "key-1",
          lastCorrelationId: "corr-1",
          createdAt: "2026-09-18T00:00:00.000Z",
          updatedAt: "2026-09-18T00:00:00.000Z",
          updatedBy: "platform-admin-1",
        }),
        saveWithAudit: vi.fn(),
        findReceipt: vi.fn(),
      },
    });

    await expect(
      service.confirmCondition({
        context,
        encounterId: "encounter-1",
        actor,
        correlationId: "corr-condition-syn",
        idempotencyKey: "idem-condition-syn",
        condition: {
          encounterId: "encounter-1",
          code: [
            {
              system: "urn:cn:gb-t-15657:2021",
              code: "SYN-TCM-COLD",
            },
          ],
          clinicalStatus: "active",
          verificationStatus: "confirmed",
        },
      }),
    ).rejects.toMatchObject({ code: "DIAGNOSIS_CODE_NOT_IN_CATALOG" });
    expect(createCondition).not.toHaveBeenCalled();

    await expect(
      service.confirmCondition({
        context,
        encounterId: "encounter-1",
        actor,
        correlationId: "corr-condition-fake",
        idempotencyKey: "idem-condition-fake",
        condition: {
          encounterId: "encounter-1",
          code: [
            {
              system: "urn:cn:gb-t-15657:2021",
              code: "NOT-A-REAL-GBT-CODE",
            },
          ],
          clinicalStatus: "active",
          verificationStatus: "confirmed",
        },
      }),
    ).rejects.toMatchObject({ code: "DIAGNOSIS_CATALOG_UNAVAILABLE" });
    expect(createCondition).not.toHaveBeenCalled();
  });
});

describe("W04 exact confirmed diagnosis replay", () => {
  const confirmed = () => ({
    id: "condition-original",
    version: "7",
    encounterId: "encounter-1",
    clinicalStatus: "active" as const,
    verificationStatus: "confirmed" as const,
    code: [{ system: "http://hl7.org/fhir/sid/icd-10", code: "I10" }],
  });
  const input = () => ({
    context,
    actor,
    encounterId: "encounter-1",
    correlationId: "corr-replay",
    idempotencyKey: "same-original-key",
    condition: {
      encounterId: "encounter-1",
      code: confirmed().code,
      clinicalStatus: "active" as const,
      verificationStatus: "confirmed" as const,
    },
  });
  function succeeded() {
    return intentRepository({
      begin: vi.fn().mockResolvedValue({
        id: "intent-original",
        idempotencyReference: "a".repeat(64),
        isReplay: true,
        status: "SUCCEEDED",
        resourceType: "Condition",
        resourceId: "condition-original",
        resourceVersion: "7",
      }),
    });
  }
  it("returns the original operation resource instead of an earlier same-code record", async () => {
    const find = vi.fn().mockResolvedValue(confirmed());
    const broad = vi
      .fn()
      .mockResolvedValue([{ ...confirmed(), id: "same-code-wrong-record" }]);
    const create = vi.fn();
    const recordRead = vi.fn().mockResolvedValue(undefined);
    const service = new ClinicalRecordApplicationService({
      gateway: gateway({
        findConditionByIdempotencyReference: find,
        listConditions: broad,
        createCondition: create,
      }),
      accessAuditRepository: { recordRead },
      writeIntentRepository: succeeded(),
    });
    await expect(service.confirmCondition(input())).resolves.toMatchObject({
      id: "condition-original",
      version: "7",
    });
    expect(find).toHaveBeenCalledWith(
      context,
      "patient-1",
      "encounter-1",
      "a".repeat(64),
    );
    expect(broad).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(recordRead).toHaveBeenCalledWith(
      expect.objectContaining({
        context,
        actorId: actor.id,
        patientId: "patient-1",
        encounterId: "encounter-1",
        correlationId: "corr-replay",
        resourceIds: ["Condition/condition-original"],
      }),
    );
  });
  it.each([
    "missing",
    "id",
    "version",
    "encounter",
    "namespace",
    "status",
    "codes",
  ])(
    "cannot write again or return an unverified successful replay: %s",
    async (field) => {
      const item = confirmed();
      if (field === "id") item.id = "other-condition";
      if (field === "version") item.version = "8";
      if (field === "encounter") item.encounterId = "encounter-2";
      if (field === "namespace")
        item.code[0]!.system = "urn:ai-clinic:nhc-icd10-clinical:2.0";
      if (field === "status")
        (item as { verificationStatus: string }).verificationStatus =
          "entered-in-error";
      if (field === "codes")
        item.code.push({
          system: "http://hl7.org/fhir/sid/icd-10",
          code: "J06.9",
        });
      const create = vi
        .fn()
        .mockResolvedValue({ id: "new-duplicate", version: "1" });
      const repository = succeeded();
      const recordRead = vi.fn();
      const service = new ClinicalRecordApplicationService({
        gateway: gateway({
          findConditionByIdempotencyReference: vi
            .fn()
            .mockResolvedValue(field === "missing" ? undefined : item),
          listConditions: vi
            .fn()
            .mockResolvedValue(field === "missing" ? [] : [item]),
          createCondition: create,
        }),
        accessAuditRepository: { recordRead },
        writeIntentRepository: repository,
      });
      await expect(service.confirmCondition(input())).rejects.toMatchObject({
        code: "CLINICAL_WRITE_REPLAY_UNAVAILABLE",
      });
      expect(create).not.toHaveBeenCalled();
      expect(repository.recordSuccess).not.toHaveBeenCalled();
      expect(repository.recordFailure).not.toHaveBeenCalled();
      expect(repository.markOutcomeUnknown).not.toHaveBeenCalled();
      expect(recordRead).not.toHaveBeenCalled();
    },
  );
  it("requires read audit before returning the original successful result", async () => {
    const create = vi.fn();
    const repository = succeeded();
    const service = new ClinicalRecordApplicationService({
      gateway: gateway({
        findConditionByIdempotencyReference: vi
          .fn()
          .mockResolvedValue(confirmed()),
        listConditions: vi.fn().mockResolvedValue([confirmed()]),
        createCondition: create,
      }),
      accessAuditRepository: {
        recordRead: vi.fn().mockRejectedValue(new Error("audit unavailable")),
      },
      writeIntentRepository: repository,
    });
    await expect(service.confirmCondition(input())).rejects.toMatchObject({
      code: "CLINICAL_AUDIT_UNAVAILABLE",
    });
    expect(create).not.toHaveBeenCalled();
    expect(repository.recordSuccess).not.toHaveBeenCalled();
  });
  it("maps a failed source read without exposing the cause or retrying the write", async () => {
    const create = vi.fn();
    const recordRead = vi.fn();
    const repository = succeeded();
    const service = new ClinicalRecordApplicationService({
      gateway: gateway({
        findConditionByIdempotencyReference: vi
          .fn()
          .mockRejectedValue(new Error("untrusted upstream details")),
        createCondition: create,
      }),
      accessAuditRepository: { recordRead },
      writeIntentRepository: repository,
    });
    await expect(service.confirmCondition(input())).rejects.toMatchObject({
      code: "CLINICAL_WRITE_REPLAY_UNAVAILABLE",
    });
    expect(create).not.toHaveBeenCalled();
    expect(recordRead).not.toHaveBeenCalled();
    expect(repository.markOutcomeUnknown).not.toHaveBeenCalled();
  });
  it.each([
    "resourceType",
    "resourceId",
    "resourceVersion",
    "idempotencyReference",
  ])(
    "an incomplete successful receipt cannot authorize a lookup or new write: %s",
    async (field) => {
      const repository = succeeded();
      const receipt = await repository.begin({} as never);
      (receipt as unknown as Record<string, unknown>)[field] = undefined;
      repository.begin = vi.fn().mockResolvedValue(receipt);
      const find = vi.fn();
      const create = vi.fn();
      const service = new ClinicalRecordApplicationService({
        gateway: gateway({
          findConditionByIdempotencyReference: find,
          createCondition: create,
        }),
        accessAuditRepository: { recordRead: vi.fn() },
        writeIntentRepository: repository,
      });
      await expect(service.confirmCondition(input())).rejects.toMatchObject({
        code: "CLINICAL_WRITE_REPLAY_UNAVAILABLE",
      });
      expect(find).not.toHaveBeenCalled();
      expect(create).not.toHaveBeenCalled();
    },
  );
});

describe("ACI-0368 direct Condition source metadata rejection", () => {
  it.each(["root", "coding"])(
    "rejects %s metadata even when an internal caller bypasses HTTP",
    async (level) => {
      const clinicalGateway = gateway({
        createCondition: vi
          .fn()
          .mockResolvedValue({ id: "condition-source-guard", version: "1" }),
      });
      const repository = intentRepository();
      const service = new ClinicalRecordApplicationService({
        gateway: clinicalGateway,
        accessAuditRepository: { recordRead: vi.fn() },
        writeIntentRepository: repository,
      });
      const coding = {
        system: "http://hl7.org/fhir/sid/icd-10",
        code: "J06.9",
        display: "急性上呼吸道感染",
      };
      const condition = {
        encounterId: "encounter-1",
        clinicalStatus: "active",
        verificationStatus: "confirmed",
        code: [
          level === "coding"
            ? { ...coding, catalogVersion: "2022-STAGED" }
            : coding,
        ],
        ...(level === "root" ? { releaseId: "unadmitted-staged-release" } : {}),
      };
      await expect(
        service.confirmCondition({
          context,
          actor,
          encounterId: "encounter-1",
          correlationId: "corr-source-guard",
          idempotencyKey: "source-guard-key",
          condition: condition as never,
        }),
      ).rejects.toMatchObject({ name: "ZodError" });
      expect(clinicalGateway.assertEncounterScope).not.toHaveBeenCalled();
      expect(repository.begin).not.toHaveBeenCalled();
      expect(clinicalGateway.createCondition).not.toHaveBeenCalled();
    },
  );
});
