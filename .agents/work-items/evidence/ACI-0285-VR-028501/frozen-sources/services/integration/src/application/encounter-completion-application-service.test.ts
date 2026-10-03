import { describe, expect, it, vi } from "vitest";
import type { EncounterCompletionApplicationDependencies } from "./encounter-completion-application-service.js";
import { EncounterCompletionApplicationService } from "./encounter-completion-application-service.js";

const context = { tenantId: "tenant-a", clinicId: "clinic-a" };
const completed = {
  id: "encounter-1",
  patientId: "patient-1",
  status: "finished" as const,
  startedAt: "2026-09-11T01:00:00.000Z",
  endedAt: "2026-09-11T02:00:00.000Z",
  version: "8",
};

function dependencies(
  overrides: Partial<EncounterCompletionApplicationDependencies> = {},
): EncounterCompletionApplicationDependencies {
  const clinicalGateway = {
    getEncounterLifecycle: vi.fn().mockResolvedValue({
      id: "encounter-1",
      patientId: "patient-1",
      status: "in-progress",
      startedAt: "2026-09-11T01:00:00.000Z",
      version: "7",
    }),
    completeEncounter: vi.fn().mockResolvedValue(completed),
    findCompletedEncounterByIdempotencyReference: vi
      .fn()
      .mockResolvedValue(undefined),
  };
  return {
    clinicalGateway: clinicalGateway as never,
    clinicalRecordGateway: {
      listConditions: vi.fn().mockResolvedValue([
        {
          id: "condition-1",
          version: "1",
          encounterId: "encounter-1",
          clinicalStatus: "active",
          verificationStatus: "confirmed",
          code: [],
        },
      ]),
    } as never,
    encounterNoteRepository: {
      findDraft: vi.fn().mockResolvedValue({ formalState: "confirmed" }),
    } as never,
    prescriptionDraftRepository: {
      findDraft: vi.fn().mockResolvedValue({ status: "DECLINED" }),
    } as never,
    billingProvider: {
      getEncounterStatus: vi.fn().mockResolvedValue({
        encounterId: "encounter-1",
        status: "PAID",
        chargeCount: 1,
      }),
    } as never,
    dispenseVerificationRepository: {
      findByEncounter: vi.fn().mockResolvedValue(undefined),
    } as never,
    stockPostingRepository: {
      listByEncounter: vi.fn().mockResolvedValue([]),
    } as never,
    patientConfirmationGate: {
      findBoundEncounter: vi.fn().mockResolvedValue(true),
    } as never,
    writeIntentRepository: {
      begin: vi.fn().mockResolvedValue({
        id: "intent-1",
        idempotencyReference: "a".repeat(64),
        isReplay: false,
        status: "PENDING",
      }),
      recordSuccess: vi.fn().mockResolvedValue(undefined),
      recordFailure: vi.fn().mockResolvedValue(undefined),
      markOutcomeUnknown: vi.fn().mockResolvedValue(undefined),
      listOutstanding: vi.fn(),
    },
    ...overrides,
  };
}

function request() {
  return {
    context,
    encounterId: "encounter-1",
    actorId: "doctor-1",
    actorRole: "DOCTOR" as const,
    correlationId: "correlation-1",
    idempotencyKey: "encounter-complete-1",
    completedAt: "2026-09-11T02:00:00.000Z",
  };
}

describe("EncounterCompletionApplicationService", () => {
  it("records durable intent before the scoped FHIR completion and success audit", async () => {
    const deps = dependencies();
    const result = await new EncounterCompletionApplicationService(
      deps,
    ).complete(request());

    expect(result).toEqual({ encounter: completed, replayed: false });
    expect(deps.writeIntentRepository.begin).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: "ENCOUNTER_COMPLETE",
        patientId: "patient-1",
        encounterId: "encounter-1",
        previousVersion: "7",
      }),
    );
    expect(deps.clinicalGateway.completeEncounter).toHaveBeenCalledWith(
      expect.objectContaining({
        encounterId: "encounter-1",
        patientId: "patient-1",
        idempotencyReference: "a".repeat(64),
      }),
    );
    expect(deps.writeIntentRepository.recordSuccess).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "ENCOUNTER_COMPLETED",
        resourceType: "Encounter",
        resourceVersion: "8",
      }),
    );
    expect(
      vi.mocked(deps.writeIntentRepository.begin).mock.invocationCallOrder[0],
    ).toBeLessThan(
      vi.mocked(deps.clinicalGateway.completeEncounter!).mock
        .invocationCallOrder[0]!,
    );
  });

  it("blocks before the FHIR write when a formal prerequisite is missing", async () => {
    const deps = dependencies({
      patientConfirmationGate: {
        findBoundEncounter: vi.fn().mockResolvedValue(false),
      } as never,
    });
    await expect(
      new EncounterCompletionApplicationService(deps).complete(request()),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: "ENCOUNTER_COMPLETION_BLOCKED",
    });
    expect(deps.clinicalGateway.completeEncounter).not.toHaveBeenCalled();
    expect(deps.writeIntentRepository.recordFailure).toHaveBeenCalledWith({
      intentId: "intent-1",
      errorCode: "ENCOUNTER_COMPLETION_BLOCKED",
      correlationId: "correlation-1",
    });
  });

  it("fails closed before readiness reads when the intent audit cannot be written", async () => {
    const deps = dependencies({
      writeIntentRepository: {
        ...dependencies().writeIntentRepository,
        begin: vi.fn().mockRejectedValue(new Error("db unavailable")),
      },
    });
    await expect(
      new EncounterCompletionApplicationService(deps).complete(request()),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: "CLINICAL_AUDIT_UNAVAILABLE",
    });
    expect(deps.encounterNoteRepository.findDraft).not.toHaveBeenCalled();
    expect(deps.clinicalGateway.completeEncounter).not.toHaveBeenCalled();
  });

  it("returns outcome unknown when FHIR succeeds but success audit fails", async () => {
    const deps = dependencies();
    vi.mocked(deps.writeIntentRepository.recordSuccess).mockRejectedValueOnce(
      new Error("audit unavailable"),
    );
    await expect(
      new EncounterCompletionApplicationService(deps).complete(request()),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: "CLINICAL_WRITE_OUTCOME_UNKNOWN",
    });
    expect(deps.writeIntentRepository.markOutcomeUnknown).toHaveBeenCalled();
  });

  it("reconciles a replayed unknown result without a second FHIR update", async () => {
    const deps = dependencies();
    vi.mocked(deps.clinicalGateway.getEncounterLifecycle!).mockResolvedValue({
      ...completed,
      status: "finished",
    });
    vi.mocked(deps.writeIntentRepository.begin).mockResolvedValue({
      id: "intent-1",
      idempotencyReference: "a".repeat(64),
      isReplay: true,
      status: "OUTCOME_UNKNOWN",
    });
    vi.mocked(
      deps.clinicalGateway.findCompletedEncounterByIdempotencyReference!,
    ).mockResolvedValue(completed);

    await expect(
      new EncounterCompletionApplicationService(deps).complete(request()),
    ).resolves.toEqual({ encounter: completed, replayed: true });
    expect(deps.clinicalGateway.completeEncounter).not.toHaveBeenCalled();
    expect(deps.writeIntentRepository.recordSuccess).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: "CLINICAL_WRITE_RECONCILED" }),
    );
  });
});
