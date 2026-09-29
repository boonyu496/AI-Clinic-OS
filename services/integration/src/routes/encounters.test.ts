import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../app.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import { AppError } from "../errors.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { EncounterAccessAuditRepository } from "../ports/encounter-access-audit-repository.js";
import type { PatientConfirmationAuditRepository } from "../ports/patient-confirmation-audit-repository.js";
import type { PatientConfirmationGate } from "../ports/patient-confirmation-gate.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";
import { todayBoardRouteFixture } from "../testing/today-board-route-fixture.js";

const apps: ReturnType<typeof buildApp>[] = [];
const confirmationId = "123e4567-e89b-42d3-a456-426614174000";
const headers = {
  "x-tenant-id": "tenant-a",
  "x-clinic-id": "clinic-a",
};

function principal(id = "doctor-1"): AuthenticatedPrincipal {
  const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };
  return {
    id,
    roleAssignments: [{ role: "DOCTOR", ...scope, active: true }],
    clinicMemberships: [{ ...scope, active: true }],
    clinicalQualifications: [
      {
        type: "PHYSICIAN",
        ...scope,
        active: true,
        practitionerReference: "PractitionerRole/doctor-1",
      },
    ],
  };
}

function unauthorizedPrincipal(id = "other-doctor"): AuthenticatedPrincipal {
  const otherScope = { tenantId: "tenant-other", clinicId: "clinic-other" };
  return {
    id,
    roleAssignments: [{ role: "DOCTOR", ...otherScope, active: true }],
    clinicMemberships: [{ ...otherScope, active: true }],
    clinicalQualifications: [
      { type: "PHYSICIAN", ...otherScope, active: true },
    ],
  };
}

function gateway(overrides: Partial<ClinicalGateway> = {}): ClinicalGateway {
  return {
    checkReady: vi.fn().mockResolvedValue(undefined),
    searchPatientCandidates: vi.fn().mockResolvedValue([]),
    getPatientCandidate: vi.fn().mockResolvedValue({
      id: "patient-1",
      displayName: "张三",
      matchedBy: [],
      requiresHumanConfirmation: true,
    }),
    registerPatient: vi.fn(),
    startEncounter: vi.fn().mockResolvedValue({
      id: "encounter-1",
      patientId: "patient-1",
      status: "in-progress",
      startedAt: "2026-09-04T00:00:00.000Z",
    }),
    getEncounter: vi.fn().mockResolvedValue({
      id: "encounter-1",
      patientId: "patient-1",
      status: "in-progress",
      startedAt: "2026-09-04T00:00:00.000Z",
    }),
    getDoctorWorkspace: vi.fn(),
    ...overrides,
  };
}

function dependencies(overrides?: {
  gate?: Partial<PatientConfirmationGate>;
  audit?: Partial<PatientConfirmationAuditRepository>;
  encounterAudit?: Partial<EncounterAccessAuditRepository>;
}) {
  return {
    patientConfirmationGate: {
      issue: vi.fn().mockResolvedValue({
        id: confirmationId,
        patientId: "patient-1",
        expiresAt: "2026-09-04T00:05:00.000Z",
      }),
      bindToEncounter: vi.fn().mockResolvedValue(undefined),
      attachBoundEncounter: vi.fn().mockResolvedValue(undefined),
      findBoundEncounter: vi.fn().mockResolvedValue(false),
      ...overrides?.gate,
    } satisfies PatientConfirmationGate,
    patientConfirmationAuditRepository: {
      recordConfirmation: vi.fn().mockResolvedValue(undefined),
      recordEncounterBinding: vi.fn().mockResolvedValue(undefined),
      ...overrides?.audit,
    } satisfies PatientConfirmationAuditRepository,
    encounterAccessAuditRepository: {
      recordEncounterSummaryRead: vi.fn().mockResolvedValue(undefined),
      ...overrides?.encounterAudit,
    } satisfies EncounterAccessAuditRepository,
  };
}

const principalResolver: PrincipalResolver = {
  resolve: vi.fn().mockImplementation(async (request) => {
    const caller = request.headers["x-caller-id"];
    if (caller === "unauthorized") {
      return unauthorizedPrincipal();
    }
    return principal();
  }),
};

afterEach(async () => {
  while (apps.length > 0) {
    const app = apps.pop();
    if (app) {
      await app.close();
    }
  }
});

describe("Encounter routes (Quick Visit & Encounter read)", () => {
  describe("POST /v1/encounters (Quick Visit)", () => {
    it("creates an Encounter for Quick Visit without requiring an appointment", async () => {
      const clinicalGateway = gateway();
      const confirmationDependencies = dependencies();
      const app = buildApp({
        clinicalGateway,
        principalResolver,
        ...confirmationDependencies,
      });
      apps.push(app);

      const response = await app.inject({
        method: "POST",
        url: "/v1/encounters",
        headers: {
          ...headers,
          "idempotency-key": "encounter-request-quick-1",
          "x-correlation-id": "correlation-quick-1",
        },
        payload: { patientId: "patient-1", confirmationId },
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({
        data: {
          encounter: {
            id: "encounter-1",
            patientId: "patient-1",
            status: "in-progress",
            startedAt: "2026-09-04T00:00:00.000Z",
          },
        },
        correlationId: "correlation-quick-1",
      });
      expect(
        confirmationDependencies.patientConfirmationGate.bindToEncounter,
      ).toHaveBeenCalledWith({
        context: { tenantId: "tenant-a", clinicId: "clinic-a" },
        patientId: "patient-1",
        actorId: "doctor-1",
        confirmationId,
        encounterIdempotencyKey: "encounter-request-quick-1",
      });
      expect(clinicalGateway.startEncounter).toHaveBeenCalledWith(
        { tenantId: "tenant-a", clinicId: "clinic-a" },
        "patient-1",
        "encounter-request-quick-1",
      );
      expect(
        confirmationDependencies.patientConfirmationGate.attachBoundEncounter,
      ).toHaveBeenCalledWith({
        context: { tenantId: "tenant-a", clinicId: "clinic-a" },
        patientId: "patient-1",
        actorId: "doctor-1",
        confirmationId,
        encounterId: "encounter-1",
      });
    });

    it("projects WAITING_INTAKE after Encounter create without blocking care", async () => {
      const clinicalGateway = gateway();
      const confirmationDependencies = dependencies();
      const todayTaskProjectionRepository = {
        listOpen: vi.fn(),
        upsert: vi.fn().mockResolvedValue({
          id: "encounter-1",
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          businessDate: "2026-09-11",
          kind: "WAITING_INTAKE",
          sourceKind: "ENCOUNTER",
          sourceId: "encounter-1",
          encounterId: "encounter-1",
          patientId: "patient-1",
          status: "OPEN",
          openedAt: "2026-09-11T03:00:00.000Z",
        }),
      };
      const app = buildApp({
        clinicalGateway,
        principalResolver,
        ...confirmationDependencies,
        todayTaskProjectionRepository,
        now: () => new Date("2026-09-11T03:00:00.000Z"),
      });
      apps.push(app);

      const response = await app.inject({
        method: "POST",
        url: "/v1/encounters",
        headers: {
          ...headers,
          "idempotency-key": "encounter-request-board-1",
          "x-correlation-id": "correlation-board-1",
        },
        payload: { patientId: "patient-1", confirmationId },
      });

      expect(response.statusCode).toBe(200);
      expect(todayTaskProjectionRepository.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: "WAITING_INTAKE",
          sourceKind: "ENCOUNTER",
          sourceId: "encounter-1",
          encounterId: "encounter-1",
          patientId: "patient-1",
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          businessDate: "2026-09-11",
          status: "OPEN",
        }),
      );
      expect(
        JSON.stringify(todayTaskProjectionRepository.upsert.mock.calls[0]),
      ).not.toMatch(/SOAP|amountMinor|quantity/);
    });

    it("still creates the Encounter when today-board projection fails", async () => {
      const clinicalGateway = gateway();
      const confirmationDependencies = dependencies();
      const app = buildApp({
        clinicalGateway,
        principalResolver,
        ...confirmationDependencies,
        todayTaskProjectionRepository: {
          listOpen: vi.fn(),
          upsert: vi
            .fn()
            .mockRejectedValue(new Error("projection unavailable")),
        },
      });
      apps.push(app);

      const response = await app.inject({
        method: "POST",
        url: "/v1/encounters",
        headers: {
          ...headers,
          "idempotency-key": "encounter-request-board-fail-1",
          "x-correlation-id": "correlation-board-fail-1",
        },
        payload: { patientId: "patient-1", confirmationId },
      });

      expect(response.statusCode).toBe(200);
      expect(clinicalGateway.startEncounter).toHaveBeenCalledOnce();
      expect(response.json().data.encounter.id).toBe("encounter-1");
    });

    it("still creates the Encounter when confirmation encounter attach fails", async () => {
      const clinicalGateway = gateway();
      const confirmationDependencies = dependencies({
        gate: {
          attachBoundEncounter: vi
            .fn()
            .mockRejectedValue(new Error("attach unavailable")),
        },
      });
      const app = buildApp({
        clinicalGateway,
        principalResolver,
        ...confirmationDependencies,
      });
      apps.push(app);

      const response = await app.inject({
        method: "POST",
        url: "/v1/encounters",
        headers: {
          ...headers,
          "idempotency-key": "encounter-request-attach-fail-1",
          "x-correlation-id": "correlation-attach-fail-1",
        },
        payload: { patientId: "patient-1", confirmationId },
      });

      expect(response.statusCode).toBe(200);
      expect(clinicalGateway.startEncounter).toHaveBeenCalledOnce();
      expect(response.json().data.encounter.id).toBe("encounter-1");
    });

    it("writes binding audit before creating the Encounter", async () => {
      const clinicalGateway = gateway();
      const confirmationDependencies = dependencies();
      const app = buildApp({
        clinicalGateway,
        principalResolver,
        ...confirmationDependencies,
      });
      apps.push(app);

      const response = await app.inject({
        method: "POST",
        url: "/v1/encounters",
        headers: {
          ...headers,
          "idempotency-key": "encounter-request-audit-1",
          "x-correlation-id": "encounter-correlation-1",
        },
        payload: { patientId: "patient-1", confirmationId },
      });

      expect(response.statusCode).toBe(200);
      expect(
        confirmationDependencies.patientConfirmationAuditRepository
          .recordEncounterBinding,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          confirmationId,
          correlationId: "encounter-correlation-1",
          encounterIdempotencyKey: "encounter-request-audit-1",
          patientId: "patient-1",
          actorId: "doctor-1",
          actorRole: "DOCTOR",
        }),
      );
      expect(
        vi.mocked(
          confirmationDependencies.patientConfirmationAuditRepository
            .recordEncounterBinding,
        ).mock.invocationCallOrder[0],
      ).toBeLessThan(
        vi.mocked(clinicalGateway.startEncounter).mock.invocationCallOrder[0]!,
      );
    });

    it("fails closed before the Encounter write when binding audit is unavailable", async () => {
      const clinicalGateway = gateway();
      const confirmationDependencies = dependencies({
        audit: {
          recordEncounterBinding: vi
            .fn()
            .mockRejectedValue(new Error("audit write failure")),
        },
      });
      const app = buildApp({
        clinicalGateway,
        principalResolver,
        ...confirmationDependencies,
      });
      apps.push(app);

      const response = await app.inject({
        method: "POST",
        url: "/v1/encounters",
        headers: {
          ...headers,
          "idempotency-key": "encounter-request-audit-fail",
        },
        payload: { patientId: "patient-1", confirmationId },
      });

      expect(response.statusCode).toBe(503);
      expect(response.json()).toMatchObject({
        error: {
          code: "PATIENT_CONFIRMATION_BINDING_AUDIT_FAILED",
          retryable: true,
        },
      });
      expect(clinicalGateway.startEncounter).not.toHaveBeenCalled();
    });

    it("rejects a direct Encounter request without a confirmation receipt", async () => {
      const clinicalGateway = gateway();
      const confirmationDependencies = dependencies();
      const app = buildApp({
        clinicalGateway,
        principalResolver,
        ...confirmationDependencies,
      });
      apps.push(app);

      const response = await app.inject({
        method: "POST",
        url: "/v1/encounters",
        headers: { ...headers, "idempotency-key": "encounter-no-receipt" },
        payload: { patientId: "patient-1" },
      });

      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({
        error: { code: "VALIDATION_ERROR", retryable: false },
      });
      expect(
        confirmationDependencies.patientConfirmationGate.bindToEncounter,
      ).not.toHaveBeenCalled();
      expect(clinicalGateway.startEncounter).not.toHaveBeenCalled();
    });

    it("rejects an Encounter request missing idempotency-key", async () => {
      const clinicalGateway = gateway();
      const confirmationDependencies = dependencies();
      const app = buildApp({
        clinicalGateway,
        principalResolver,
        ...confirmationDependencies,
      });
      apps.push(app);

      const response = await app.inject({
        method: "POST",
        url: "/v1/encounters",
        headers,
        payload: { patientId: "patient-1", confirmationId },
      });

      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({
        error: { code: "VALIDATION_ERROR", retryable: false },
      });
      expect(clinicalGateway.startEncounter).not.toHaveBeenCalled();
    });

    it("denies Encounter creation when principal does not have clinic access", async () => {
      const clinicalGateway = gateway();
      const confirmationDependencies = dependencies();
      const app = buildApp({
        clinicalGateway,
        principalResolver,
        ...confirmationDependencies,
      });
      apps.push(app);

      const response = await app.inject({
        method: "POST",
        url: "/v1/encounters",
        headers: {
          ...headers,
          "idempotency-key": "encounter-unauth-1",
          "x-caller-id": "unauthorized",
        },
        payload: { patientId: "patient-1", confirmationId },
      });

      expect(response.statusCode).toBe(403);
      expect(response.json()).toMatchObject({
        error: { code: "CLINICAL_ACCESS_FORBIDDEN" },
      });
      expect(clinicalGateway.startEncounter).not.toHaveBeenCalled();
    });

    it("propagates gate errors when confirmation receipt is invalid or expired", async () => {
      const clinicalGateway = gateway();
      const confirmationDependencies = dependencies({
        gate: {
          bindToEncounter: vi
            .fn()
            .mockRejectedValue(
              new AppError(
                409,
                "PATIENT_CONFIRMATION_REQUIRED",
                "患者确认回执已过期或不存在，请重新确认患者。",
                false,
              ),
            ),
        },
      });
      const app = buildApp({
        clinicalGateway,
        principalResolver,
        ...confirmationDependencies,
      });
      apps.push(app);

      const response = await app.inject({
        method: "POST",
        url: "/v1/encounters",
        headers: { ...headers, "idempotency-key": "encounter-expired" },
        payload: { patientId: "patient-1", confirmationId },
      });

      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({
        error: { code: "PATIENT_CONFIRMATION_REQUIRED" },
      });
      expect(clinicalGateway.startEncounter).not.toHaveBeenCalled();
    });
  });

  describe("POST /v1/encounters/:encounterId/complete", () => {
    it("closes a cross-day waiting task through the authorized completion API", async () => {
      const now = new Date("2026-09-04T10:00:00.000Z");
      const board = todayBoardRouteFixture(now);
      const clinicalGateway = gateway({
        getEncounterLifecycle: vi.fn().mockResolvedValue({
          id: "encounter-1",
          patientId: "patient-1",
          status: "in-progress",
          startedAt: now.toISOString(),
          version: "7",
        }),
        completeEncounter: vi.fn().mockResolvedValue({
          id: "encounter-1",
          patientId: "patient-1",
          status: "finished",
          startedAt: now.toISOString(),
          endedAt: now.toISOString(),
          version: "8",
        }),
        findCompletedEncounterByIdempotencyReference: vi
          .fn()
          .mockResolvedValue(undefined),
      });
      const app = buildApp({
        ...board.options,
        ...dependencies({
          gate: { findBoundEncounter: vi.fn().mockResolvedValue(true) },
        }),
        clinicalGateway,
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
        clinicalWriteIntentRepository: {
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
        principalResolver,
        now: () => now,
      });
      apps.push(app);
      const started = await app.inject({
        method: "POST",
        url: "/v1/encounters",
        headers: { ...headers, "idempotency-key": "board-encounter-start" },
        payload: { patientId: "patient-1", confirmationId },
      });
      expect(started.statusCode).toBe(200);
      expect((await board.counts(app, "2026-09-04")).waitingIntake).toBe(1);
      expect((await board.counts(app, "2026-09-05")).waitingIntake).toBe(1);

      const completed = await app.inject({
        method: "POST",
        url: "/v1/encounters/encounter-1/complete",
        headers: { ...headers, "idempotency-key": "board-encounter-complete" },
        payload: { acknowledged: true },
      });
      expect(completed.statusCode).toBe(200);
      expect((await board.counts(app, "2026-09-05")).waitingIntake).toBe(0);
    });
    it("requires an explicit acknowledgement", async () => {
      const app = buildApp({
        clinicalGateway: gateway(),
        principalResolver,
        ...dependencies(),
      });
      apps.push(app);
      const response = await app.inject({
        method: "POST",
        url: "/v1/encounters/encounter-1/complete",
        headers: { ...headers, "idempotency-key": "complete-1" },
        payload: { acknowledged: false },
      });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({
        error: { code: "VALIDATION_ERROR" },
      });
    });

    it("fails closed when the completion workflow dependencies are absent", async () => {
      const app = buildApp({
        clinicalGateway: gateway(),
        principalResolver,
        ...dependencies(),
      });
      apps.push(app);
      const response = await app.inject({
        method: "POST",
        url: "/v1/encounters/encounter-1/complete",
        headers: { ...headers, "idempotency-key": "complete-2" },
        payload: { acknowledged: true },
      });
      expect(response.statusCode).toBe(503);
      expect(response.json()).toMatchObject({
        error: { code: "CLINICAL_PLATFORM_UNCONFIGURED" },
      });
    });

    it("denies an out-of-scope principal before completion dependencies", async () => {
      const clinicalGateway = gateway();
      const app = buildApp({
        clinicalGateway,
        principalResolver,
        ...dependencies(),
      });
      apps.push(app);
      const response = await app.inject({
        method: "POST",
        url: "/v1/encounters/encounter-1/complete",
        headers: {
          ...headers,
          "x-caller-id": "unauthorized",
          "idempotency-key": "complete-3",
        },
        payload: { acknowledged: true },
      });
      expect(response.statusCode).toBe(403);
      expect(clinicalGateway.getEncounter).not.toHaveBeenCalled();
    });
  });

  describe("GET /v1/encounters/:encounterId", () => {
    it("returns encounter summary and records an ENCOUNTER_SUMMARY_VIEWED audit event when encounter exists within clinic scope", async () => {
      const clinicalGateway = gateway({
        getEncounter: vi.fn().mockResolvedValue({
          id: "encounter-active-1",
          patientId: "patient-1",
          status: "in-progress",
          startedAt: "2026-09-04T00:00:00.000Z",
        }),
      });
      const deps = dependencies();
      const app = buildApp({
        clinicalGateway,
        principalResolver,
        ...deps,
      });
      apps.push(app);

      const response = await app.inject({
        method: "GET",
        url: "/v1/encounters/encounter-active-1",
        headers: {
          ...headers,
          "x-correlation-id": "correlation-read-1",
        },
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({
        data: {
          encounter: {
            id: "encounter-active-1",
            patientId: "patient-1",
            status: "in-progress",
            startedAt: "2026-09-04T00:00:00.000Z",
          },
        },
        correlationId: "correlation-read-1",
      });
      expect(clinicalGateway.getEncounter).toHaveBeenCalledWith(
        { tenantId: "tenant-a", clinicId: "clinic-a" },
        "encounter-active-1",
      );
      expect(
        deps.encounterAccessAuditRepository.recordEncounterSummaryRead,
      ).toHaveBeenCalledWith({
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        patientId: "patient-1",
        encounterId: "encounter-active-1",
        actorId: "doctor-1",
        actorRole: "DOCTOR",
        correlationId: "correlation-read-1",
      });
    });

    it("returns 404 when encounter is not found in clinic scope", async () => {
      const clinicalGateway = gateway({
        getEncounter: vi
          .fn()
          .mockRejectedValue(
            new AppError(
              404,
              "ENCOUNTER_NOT_FOUND",
              "未找到当前诊所范围内的接诊记录。",
              false,
            ),
          ),
      });
      const app = buildApp({
        clinicalGateway,
        principalResolver,
        ...dependencies(),
      });
      apps.push(app);

      const response = await app.inject({
        method: "GET",
        url: "/v1/encounters/non-existent-enc",
        headers,
      });

      expect(response.statusCode).toBe(404);
      expect(response.json()).toMatchObject({
        error: { code: "ENCOUNTER_NOT_FOUND" },
      });
    });

    it("returns 400 for malformed encounterId parameter", async () => {
      const clinicalGateway = gateway();
      const app = buildApp({
        clinicalGateway,
        principalResolver,
        ...dependencies(),
      });
      apps.push(app);

      const response = await app.inject({
        method: "GET",
        url: "/v1/encounters/invalid@id!",
        headers,
      });

      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({
        error: { code: "VALIDATION_ERROR" },
      });
      expect(clinicalGateway.getEncounter).not.toHaveBeenCalled();
    });

    it("denies encounter read when principal does not have clinic access", async () => {
      const clinicalGateway = gateway();
      const app = buildApp({
        clinicalGateway,
        principalResolver,
        ...dependencies(),
      });
      apps.push(app);

      const response = await app.inject({
        method: "GET",
        url: "/v1/encounters/encounter-active-1",
        headers: {
          ...headers,
          "x-caller-id": "unauthorized",
        },
      });

      expect(response.statusCode).toBe(403);
      expect(response.json()).toMatchObject({
        error: { code: "CLINICAL_ACCESS_FORBIDDEN" },
      });
      expect(clinicalGateway.getEncounter).not.toHaveBeenCalled();
    });

    it("returns 503 when ClinicalGateway is unconfigured", async () => {
      const app = buildApp({
        principalResolver,
        ...dependencies(),
      });
      apps.push(app);

      const response = await app.inject({
        method: "GET",
        url: "/v1/encounters/encounter-1",
        headers,
      });

      expect(response.statusCode).toBe(503);
      expect(response.json()).toMatchObject({
        error: { code: "CLINICAL_PLATFORM_UNCONFIGURED" },
      });
    });

    it("fails closed with 503 ENCOUNTER_AUDIT_UNCONFIGURED and does not return encounter data when audit repository is unconfigured", async () => {
      const clinicalGateway = gateway({
        getEncounter: vi.fn().mockResolvedValue({
          id: "encounter-active-1",
          patientId: "patient-1",
          status: "in-progress",
          startedAt: "2026-09-04T00:00:00.000Z",
        }),
      });
      const deps = dependencies();
      const app = buildApp({
        clinicalGateway,
        principalResolver,
        patientConfirmationGate: deps.patientConfirmationGate,
        patientConfirmationAuditRepository:
          deps.patientConfirmationAuditRepository,
        // encounterAccessAuditRepository omitted
      });
      apps.push(app);

      const response = await app.inject({
        method: "GET",
        url: "/v1/encounters/encounter-active-1",
        headers,
      });

      expect(response.statusCode).toBe(503);
      expect(response.json()).toMatchObject({
        error: { code: "ENCOUNTER_AUDIT_UNCONFIGURED" },
      });
      expect(response.json()).not.toHaveProperty("data");
    });

    it("fails closed with 503 ENCOUNTER_ACCESS_AUDIT_FAILED and does not return encounter data when audit write fails", async () => {
      const clinicalGateway = gateway({
        getEncounter: vi.fn().mockResolvedValue({
          id: "encounter-active-1",
          patientId: "patient-1",
          status: "in-progress",
          startedAt: "2026-09-04T00:00:00.000Z",
        }),
      });
      const deps = dependencies({
        encounterAudit: {
          recordEncounterSummaryRead: vi
            .fn()
            .mockRejectedValue(new Error("Audit DB down")),
        },
      });
      const app = buildApp({
        clinicalGateway,
        principalResolver,
        ...deps,
      });
      apps.push(app);

      const response = await app.inject({
        method: "GET",
        url: "/v1/encounters/encounter-active-1",
        headers,
      });

      expect(response.statusCode).toBe(503);
      expect(response.json()).toMatchObject({
        error: { code: "ENCOUNTER_ACCESS_AUDIT_FAILED" },
      });
      expect(response.json()).not.toHaveProperty("data");
    });
  });
});
