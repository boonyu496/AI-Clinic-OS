import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../app.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import { AppError } from "../errors.js";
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

function unauthorizedPrincipal(id = "other-doctor"): AuthenticatedPrincipal {
  const otherScope = { tenantId: "tenant-b", clinicId: "clinic-b" };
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
    registerPatient: vi.fn().mockResolvedValue({
      id: "patient-new",
      displayName: "李四",
      matchedBy: [],
      requiresHumanConfirmation: true,
    }),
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
  const dependencies = {
    patientConfirmationGate: {
      withAuditTransaction:
        undefined as PatientConfirmationGate["withAuditTransaction"],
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
  dependencies.patientConfirmationGate.withAuditTransaction = async (work) =>
    work(
      dependencies.patientConfirmationGate,
      dependencies.patientConfirmationAuditRepository,
    );
  return dependencies;
}

const principalResolver: PrincipalResolver = {
  resolve: vi.fn().mockResolvedValue(principal()),
};

afterEach(async () => {
  await Promise.all(apps.splice(0).map(async (app) => app.close()));
});

describe("patient search routes (GET /v1/patients/search)", () => {
  it("searches patient candidates by name and returns candidates with requiresHumanConfirmation true", async () => {
    const candidates = [
      {
        id: "patient-1",
        displayName: "张三",
        matchedBy: ["name" as const],
        maskedPhone: "138****0001",
        requiresHumanConfirmation: true as const,
      },
    ];
    const clinicalGateway = gateway({
      searchPatientCandidates: vi.fn().mockResolvedValue(candidates),
    });
    const app = buildApp({
      clinicalGateway,
      principalResolver,
      ...dependencies(),
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/patients/search?name=张三",
      headers: { ...headers, "x-correlation-id": "search-corr-1" },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.data.candidates).toHaveLength(1);
    expect(body.data.candidates[0].displayName).toBe("张三");
    expect(body.data.requiresHumanConfirmation).toBe(true);
    expect(clinicalGateway.searchPatientCandidates).toHaveBeenCalledWith(
      { tenantId: "tenant-a", clinicId: "clinic-a" },
      { name: "张三" },
    );
  });

  it("handles same-name conflicts by returning multiple distinct candidates requiring human disambiguation", async () => {
    const conflictCandidates = [
      {
        id: "patient-101",
        displayName: "王芳",
        matchedBy: ["name" as const],
        maskedPhone: "139****1111",
        gender: "female" as const,
        birthDate: "1985-05-12",
        requiresHumanConfirmation: true as const,
      },
      {
        id: "patient-102",
        displayName: "王芳",
        matchedBy: ["name" as const],
        maskedPhone: "136****2222",
        gender: "female" as const,
        birthDate: "1992-11-03",
        requiresHumanConfirmation: true as const,
      },
    ];
    const clinicalGateway = gateway({
      searchPatientCandidates: vi.fn().mockResolvedValue(conflictCandidates),
    });
    const app = buildApp({
      clinicalGateway,
      principalResolver,
      ...dependencies(),
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/patients/search?name=王芳",
      headers,
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.data.candidates).toHaveLength(2);
    expect(body.data.candidates[0].id).toBe("patient-101");
    expect(body.data.candidates[1].id).toBe("patient-102");
    expect(body.data.requiresHumanConfirmation).toBe(true);
  });

  it("searches patient candidates by phone and patientNumber", async () => {
    const clinicalGateway = gateway({
      searchPatientCandidates: vi.fn().mockResolvedValue([]),
    });
    const app = buildApp({
      clinicalGateway,
      principalResolver,
      ...dependencies(),
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/patients/search?phone=13800000001&patientNumber=P20260901",
      headers,
    });

    expect(response.statusCode).toBe(200);
    expect(clinicalGateway.searchPatientCandidates).toHaveBeenCalledWith(
      { tenantId: "tenant-a", clinicId: "clinic-a" },
      { phone: "13800000001", patientNumber: "P20260901" },
    );
  });

  it("rejects search when tenant/clinic scope headers are missing", async () => {
    const app = buildApp({
      clinicalGateway: gateway(),
      principalResolver,
      ...dependencies(),
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/patients/search?name=张三",
    });

    expect(response.statusCode).toBe(400);
  });

  it("denies patient search when principal has no clinic scope authorization", async () => {
    const unauthResolver: PrincipalResolver = {
      resolve: vi.fn().mockResolvedValue(unauthorizedPrincipal()),
    };
    const app = buildApp({
      clinicalGateway: gateway(),
      principalResolver: unauthResolver,
      ...dependencies(),
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/patients/search?name=张三",
      headers,
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({
      error: { code: "CLINICAL_ACCESS_FORBIDDEN" },
    });
  });
});

describe("patient registration routes (POST /v1/patients)", () => {
  it("registers a new minimal patient with idempotency key and returns PatientCandidate", async () => {
    const clinicalGateway = gateway();
    const app = buildApp({
      clinicalGateway,
      principalResolver,
      ...dependencies(),
    });
    apps.push(app);

    const response = await app.inject({
      method: "POST",
      url: "/v1/patients",
      headers: {
        ...headers,
        "idempotency-key": "reg-idem-001",
        "x-correlation-id": "reg-corr-001",
      },
      payload: {
        name: "李四",
        phone: "13912345678",
        gender: "male",
        birthDate: "1988-08-08",
        patientNumber: "P20260908",
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      data: { patient: { id: "patient-new", displayName: "李四" } },
      correlationId: "reg-corr-001",
    });
    expect(clinicalGateway.registerPatient).toHaveBeenCalledWith(
      { tenantId: "tenant-a", clinicId: "clinic-a" },
      {
        name: "李四",
        phone: "13912345678",
        gender: "male",
        birthDate: "1988-08-08",
        patientNumber: "P20260908",
      },
      "reg-idem-001",
    );
  });

  it("rejects patient registration missing idempotency-key header", async () => {
    const app = buildApp({
      clinicalGateway: gateway(),
      principalResolver,
      ...dependencies(),
    });
    apps.push(app);

    const response = await app.inject({
      method: "POST",
      url: "/v1/patients",
      headers,
      payload: { name: "李四" },
    });

    expect(response.statusCode).toBe(400);
  });

  it("rejects patient registration missing required name field", async () => {
    const app = buildApp({
      clinicalGateway: gateway(),
      principalResolver,
      ...dependencies(),
    });
    apps.push(app);

    const response = await app.inject({
      method: "POST",
      url: "/v1/patients",
      headers: { ...headers, "idempotency-key": "reg-idem-002" },
      payload: { phone: "13912345678" },
    });

    expect(response.statusCode).toBe(400);
  });

  it("denies patient registration when principal has no clinic scope authorization", async () => {
    const unauthResolver: PrincipalResolver = {
      resolve: vi.fn().mockResolvedValue(unauthorizedPrincipal()),
    };
    const app = buildApp({
      clinicalGateway: gateway(),
      principalResolver: unauthResolver,
      ...dependencies(),
    });
    apps.push(app);

    const response = await app.inject({
      method: "POST",
      url: "/v1/patients",
      headers: { ...headers, "idempotency-key": "reg-idem-003" },
      payload: { name: "李四" },
    });

    expect(response.statusCode).toBe(403);
  });
});

describe("patient confirmation routes (POST /v1/patients/:patientId/confirm)", () => {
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

  it("propagates 404 error when patient is not found in clinic scope", async () => {
    const clinicalGateway = gateway({
      getPatientCandidate: vi
        .fn()
        .mockRejectedValue(
          new AppError(
            404,
            "PATIENT_NOT_FOUND",
            "未找到当前诊所范围内的患者。",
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
      method: "POST",
      url: "/v1/patients/patient-nonexistent/confirm",
      headers: { ...headers, "idempotency-key": "confirmation-request-404" },
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({
      error: { code: "PATIENT_NOT_FOUND" },
    });
  });

  it("does not return a confirmation receipt when confirmation audit fails (fail-closed)", async () => {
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

  it("denies patient confirmation when principal has no clinic scope authorization", async () => {
    const unauthResolver: PrincipalResolver = {
      resolve: vi.fn().mockResolvedValue(unauthorizedPrincipal()),
    };
    const app = buildApp({
      clinicalGateway: gateway(),
      principalResolver: unauthResolver,
      ...dependencies(),
    });
    apps.push(app);

    const response = await app.inject({
      method: "POST",
      url: "/v1/patients/patient-1/confirm",
      headers: { ...headers, "idempotency-key": "confirmation-request-unauth" },
    });

    expect(response.statusCode).toBe(403);
  });
});
