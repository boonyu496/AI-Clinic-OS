import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../app.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { PatientConfirmationAuditRepository } from "../ports/patient-confirmation-audit-repository.js";
import type { PatientConfirmationGate } from "../ports/patient-confirmation-gate.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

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
    clinicalQualifications: [{ type: "PHYSICIAN", ...scope, active: true }],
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
    getEncounter: vi.fn(),
    getDoctorWorkspace: vi.fn(),
    ...overrides,
  };
}

function dependencies(overrides?: {
  gate?: Partial<PatientConfirmationGate>;
  audit?: Partial<PatientConfirmationAuditRepository>;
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
  };
}

const principalResolver: PrincipalResolver = {
  resolve: vi.fn().mockResolvedValue(principal()),
};

afterEach(async () => {
  await Promise.all(apps.splice(0).map(async (app) => app.close()));
});

describe("patient confirmation routes", () => {
  it("issues a receipt only after authorization, scoped Patient read and confirmation audit", async () => {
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
      url: "/v1/patients/patient-1/confirm",
      headers: {
        ...headers,
        "idempotency-key": "confirmation-request-1",
        "x-correlation-id": "confirmation-correlation-1",
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      data: { confirmation: { id: confirmationId, patientId: "patient-1" } },
      correlationId: "confirmation-correlation-1",
    });
    expect(clinicalGateway.getPatientCandidate).toHaveBeenCalledWith(
      { tenantId: "tenant-a", clinicId: "clinic-a" },
      "patient-1",
    );
    expect(
      confirmationDependencies.patientConfirmationAuditRepository
        .recordConfirmation,
    ).toHaveBeenCalledWith({
      context: { tenantId: "tenant-a", clinicId: "clinic-a" },
      patientId: "patient-1",
      actorId: "doctor-1",
      actorRole: "DOCTOR",
      confirmationId,
      correlationId: "confirmation-correlation-1",
    });
  });

  it("does not return a confirmation receipt when confirmation audit fails", async () => {
    const clinicalGateway = gateway();
    const confirmationDependencies = dependencies({
      audit: {
        recordConfirmation: vi
          .fn()
          .mockRejectedValue(new Error("audit unavailable")),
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
      url: "/v1/patients/patient-1/confirm",
      headers: { ...headers, "idempotency-key": "confirmation-request-2" },
    });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: { code: "PATIENT_CONFIRMATION_AUDIT_FAILED", retryable: true },
    });
    expect(clinicalGateway.startEncounter).not.toHaveBeenCalled();
  });
});
