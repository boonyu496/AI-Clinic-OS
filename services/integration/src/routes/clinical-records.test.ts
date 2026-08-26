import { describe, expect, it, vi } from "vitest";
import { buildApp } from "../app.js";
import { AppError } from "../errors.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import type { ClinicalRecordAuditRepository } from "../ports/clinical-record-audit-repository.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

const headers = {
  "x-tenant-id": "tenant-a",
  "x-clinic-id": "clinic-a",
};

const AUDIT_OPERATION_KEY = "test-managed-audit-operation-key-0123456789ab";

function doctorPrincipal(
  scope = { tenantId: "tenant-a", clinicId: "clinic-a" },
): AuthenticatedPrincipal {
  return {
    id: "doctor-1",
    authenticationIssuer: "https://idp.example.test",
    authenticationSessionId: "oidc-session:doctor-1",
    authenticationExpiresAt: new Date("2026-08-25T23:59:59.000Z"),
    roleAssignments: [{ role: "DOCTOR", ...scope, active: true }],
    clinicMemberships: [{ ...scope, active: true }],
    clinicalQualifications: [{ type: "PHYSICIAN", ...scope, active: true }],
  };
}

function resolverFor(
  principal: AuthenticatedPrincipal = doctorPrincipal(),
): PrincipalResolver {
  return { resolve: vi.fn().mockResolvedValue(principal) };
}

function auditRepository(): ClinicalRecordAuditRepository & {
  append: ReturnType<typeof vi.fn>;
} {
  return { append: vi.fn().mockResolvedValue(undefined) };
}

function gatewayStub(): ClinicalGateway & {
  recordVitalSign: ReturnType<typeof vi.fn>;
  listPatientAllergies: ReturnType<typeof vi.fn>;
  recordAllergy: ReturnType<typeof vi.fn>;
} {
  return {
    checkReady: vi.fn().mockResolvedValue(undefined),
    searchPatientCandidates: vi.fn(),
    registerPatient: vi.fn(),
    startEncounter: vi.fn(),
    getEncounter: vi.fn(),
    getDoctorWorkspace: vi.fn(),
    recordVitalSign: vi.fn().mockResolvedValue({
      id: "observation-1",
      patientId: "patient-1",
      code: "heart-rate",
      value: 72,
      unit: "bpm",
      observedAt: "2026-08-25T10:00:00.000Z",
    }),
    listPatientAllergies: vi.fn().mockResolvedValue([
      {
        id: "allergy-1",
        patientId: "patient-1",
        substance: "penicillin",
        criticality: "high",
        reaction: "rash",
      },
    ]),
    recordAllergy: vi.fn().mockResolvedValue({
      id: "allergy-2",
      patientId: "patient-1",
      substance: "sulfamethoxazole",
      criticality: "high",
      reaction: "urticaria",
    }),
  };
}

const vitalSignPayload = {
  patientId: "patient-1",
  encounterId: "encounter-1",
  code: "heart-rate",
  value: 72,
  unit: "bpm",
  observedAt: "2026-08-25T10:00:00.000Z",
};

const allergyPayload = {
  patientId: "patient-1",
  substance: "sulfamethoxazole",
  criticality: "high",
  reaction: "urticaria",
};

describe("clinical record routes (vitals/allergies, ACI-0114 fix)", () => {
  it("fails closed with 503 when the clinical platform is unconfigured", async () => {
    const app = buildApp({ principalResolver: resolverFor() });
    const response = await app.inject({
      method: "POST",
      url: "/v1/vital-signs",
      headers: { ...headers, "idempotency-key": "vital-key-1" },
      payload: vitalSignPayload,
    });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: { code: "CLINICAL_PLATFORM_UNCONFIGURED" },
    });
  });

  it("fails closed with 503 when the identity boundary is unconfigured on allergy read", async () => {
    const app = buildApp({ clinicalGateway: gatewayStub() });
    const response = await app.inject({
      method: "GET",
      url: "/v1/patients/patient-1/allergies",
      headers,
    });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: { code: "CLINICAL_IDENTITY_UNCONFIGURED" },
    });
  });

  it("fails closed with 503 CLINICAL_AUDIT_UNCONFIGURED and never calls the gateway when audit storage is absent", async () => {
    const gateway = gatewayStub();
    const app = buildApp({
      clinicalGateway: gateway,
      principalResolver: resolverFor(),
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/vital-signs",
      headers: { ...headers, "idempotency-key": "vital-audit-0" },
      payload: vitalSignPayload,
    });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: { code: "CLINICAL_AUDIT_UNCONFIGURED" },
    });
    expect(gateway.recordVitalSign).not.toHaveBeenCalled();
  });

  it("writes ATTEMPTED before and SUCCEEDED after the gateway call with full audit context", async () => {
    const gateway = gatewayStub();
    const audit = auditRepository();
    const callOrder: string[] = [];
    audit.append.mockImplementation(async (input) => {
      callOrder.push(`audit:${input.outcome}`);
    });
    gateway.recordVitalSign.mockImplementation(async () => {
      callOrder.push("gateway");
      return {
        id: "observation-1",
        patientId: "patient-1",
        code: "heart-rate",
        value: 72,
        unit: "bpm",
        observedAt: "2026-08-25T10:00:00.000Z",
      };
    });
    const app = buildApp({
      clinicalGateway: gateway,
      clinicalAuditOperationKey: AUDIT_OPERATION_KEY,
      clinicalRecordAuditRepository: audit,
      principalResolver: resolverFor(),
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/vital-signs",
      headers: { ...headers, "idempotency-key": "vital-audit-1" },
      payload: vitalSignPayload,
    });

    expect(response.statusCode).toBe(200);
    expect(audit.append).toHaveBeenCalledTimes(2);
    expect(audit.append).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        actorId: "doctor-1",
        actorRole: "DOCTOR",
        action: "VITAL_SIGN_CREATE",
        outcome: "ATTEMPTED",
        patientId: "patient-1",
        encounterId: "encounter-1",
        idempotencyKey: "vital-audit-1",
        operationId: expect.stringMatching(/^[a-f0-9]{64}$/u),
      }),
    );
    expect(audit.append).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        action: "VITAL_SIGN_CREATE",
        outcome: "SUCCEEDED",
        resourceType: "Observation",
        resourceId: "observation-1",
        idempotencyKey: "vital-audit-1",
      }),
    );
    expect(callOrder).toEqual([
      "audit:ATTEMPTED",
      "gateway",
      "audit:SUCCEEDED",
    ]);
  });

  it("fails closed with retryable 503 CLINICAL_AUDIT_WRITE_FAILED and skips the gateway when ATTEMPTED audit rejects", async () => {
    const gateway = gatewayStub();
    const audit = auditRepository();
    audit.append.mockRejectedValue(new Error("audit storage unavailable"));
    const app = buildApp({
      clinicalGateway: gateway,
      clinicalAuditOperationKey: AUDIT_OPERATION_KEY,
      clinicalRecordAuditRepository: audit,
      principalResolver: resolverFor(),
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/vital-signs",
      headers: { ...headers, "idempotency-key": "vital-audit-2" },
      payload: vitalSignPayload,
    });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: { code: "CLINICAL_AUDIT_WRITE_FAILED", retryable: true },
    });
    expect(gateway.recordVitalSign).not.toHaveBeenCalled();
  });

  it("returns retryable 503 CLINICAL_AUDIT_WRITE_FAILED when the SUCCEEDED audit rejects after the FHIR write", async () => {
    const gateway = gatewayStub();
    const audit = auditRepository();
    audit.append
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("audit storage unavailable"));
    const app = buildApp({
      clinicalGateway: gateway,
      clinicalAuditOperationKey: AUDIT_OPERATION_KEY,
      clinicalRecordAuditRepository: audit,
      principalResolver: resolverFor(),
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/vital-signs",
      headers: { ...headers, "idempotency-key": "vital-audit-3" },
      payload: vitalSignPayload,
    });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: { code: "CLINICAL_AUDIT_WRITE_FAILED", retryable: true },
    });
    expect(gateway.recordVitalSign).toHaveBeenCalledTimes(1);
  });
});

describe("clinical record routes (allergy audit, ACI-0114 fix)", () => {
  it("records an allergy through the gateway with ATTEMPTED and SUCCEEDED audit events", async () => {
    const gateway = gatewayStub();
    const audit = auditRepository();
    const app = buildApp({
      clinicalGateway: gateway,
      clinicalAuditOperationKey: AUDIT_OPERATION_KEY,
      clinicalRecordAuditRepository: audit,
      principalResolver: resolverFor(),
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/allergies",
      headers: { ...headers, "idempotency-key": "allergy-audit-1" },
      payload: allergyPayload,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      data: {
        allergy: {
          id: "allergy-2",
          patientId: "patient-1",
          substance: "sulfamethoxazole",
          criticality: "high",
        },
      },
    });
    expect(gateway.recordAllergy).toHaveBeenCalledWith(
      { tenantId: "tenant-a", clinicId: "clinic-a" },
      allergyPayload,
      "allergy-audit-1",
    );
    expect(audit.append).toHaveBeenCalledTimes(2);
    expect(audit.append).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        action: "ALLERGY_CREATE",
        outcome: "ATTEMPTED",
        idempotencyKey: "allergy-audit-1",
      }),
    );
    expect(audit.append).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        action: "ALLERGY_CREATE",
        outcome: "SUCCEEDED",
        resourceType: "AllergyIntolerance",
        resourceId: "allergy-2",
      }),
    );
  });

  it("audits a patient allergy-list read with ATTEMPTED then SUCCEEDED", async () => {
    const gateway = gatewayStub();
    const audit = auditRepository();
    const app = buildApp({
      clinicalGateway: gateway,
      clinicalAuditOperationKey: AUDIT_OPERATION_KEY,
      clinicalRecordAuditRepository: audit,
      principalResolver: resolverFor(),
    });
    const response = await app.inject({
      method: "GET",
      url: "/v1/patients/patient-1/allergies",
      headers,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      data: {
        allergies: [
          {
            id: "allergy-1",
            patientId: "patient-1",
            substance: "penicillin",
            criticality: "high",
            reaction: "rash",
          },
        ],
      },
    });
    expect(gateway.listPatientAllergies).toHaveBeenCalledWith(
      { tenantId: "tenant-a", clinicId: "clinic-a" },
      "patient-1",
    );
    expect(audit.append).toHaveBeenCalledTimes(2);
    expect(audit.append).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        action: "ALLERGY_READ",
        outcome: "ATTEMPTED",
        patientId: "patient-1",
        actorId: "doctor-1",
        actorRole: "DOCTOR",
      }),
    );
    expect(audit.append).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        action: "ALLERGY_READ",
        outcome: "SUCCEEDED",
        patientId: "patient-1",
        actorId: "doctor-1",
        actorRole: "DOCTOR",
        operationId: expect.stringMatching(/^[a-f0-9]{64}$/u),
      }),
    );
  });

  it("rejects a missing patientId on vital sign write with 400 without gateway or audit calls", async () => {
    const gateway = gatewayStub();
    const audit = auditRepository();
    const app = buildApp({
      clinicalGateway: gateway,
      clinicalAuditOperationKey: AUDIT_OPERATION_KEY,
      clinicalRecordAuditRepository: audit,
      principalResolver: resolverFor(),
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/vital-signs",
      headers: { ...headers, "idempotency-key": "vital-key-3" },
      payload: { ...vitalSignPayload, patientId: undefined },
    });

    expect(response.statusCode).toBe(400);
    expect(gateway.recordVitalSign).not.toHaveBeenCalled();
    expect(audit.append).not.toHaveBeenCalled();
  });

  it("rejects a missing idempotency key on allergy write with 400 without gateway or audit calls", async () => {
    const gateway = gatewayStub();
    const audit = auditRepository();
    const app = buildApp({
      clinicalGateway: gateway,
      clinicalAuditOperationKey: AUDIT_OPERATION_KEY,
      clinicalRecordAuditRepository: audit,
      principalResolver: resolverFor(),
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/allergies",
      headers,
      payload: allergyPayload,
    });

    expect(response.statusCode).toBe(400);
    expect(gateway.recordAllergy).not.toHaveBeenCalled();
    expect(audit.append).not.toHaveBeenCalled();
  });

  it("denies a cross-tenant clinician with 403 without gateway or audit calls", async () => {
    const gateway = gatewayStub();
    const audit = auditRepository();
    const app = buildApp({
      clinicalGateway: gateway,
      clinicalAuditOperationKey: AUDIT_OPERATION_KEY,
      clinicalRecordAuditRepository: audit,
      principalResolver: resolverFor(
        doctorPrincipal({ tenantId: "tenant-b", clinicId: "clinic-b" }),
      ),
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/vital-signs",
      headers: { ...headers, "idempotency-key": "vital-cross-1" },
      payload: vitalSignPayload,
    });

    expect(response.statusCode).toBe(403);
    expect(gateway.recordVitalSign).not.toHaveBeenCalled();
    expect(audit.append).not.toHaveBeenCalled();
  });
});

describe("clinical record audit state machine (VR-0114-R2)", () => {
  it("records ATTEMPTED then FAILED with a stable failure code when the gateway deterministically rejects", async () => {
    const gateway = gatewayStub();
    gateway.recordVitalSign.mockRejectedValue(
      new AppError(
        404,
        "ENCOUNTER_NOT_FOUND",
        "未找到当前诊所范围内的接诊记录。",
        false,
      ),
    );
    const audit = auditRepository();
    const callOrder: string[] = [];
    audit.append.mockImplementation(async (input) => {
      callOrder.push(`audit:${input.outcome}`);
    });
    const app = buildApp({
      clinicalGateway: gateway,
      clinicalAuditOperationKey: AUDIT_OPERATION_KEY,
      clinicalRecordAuditRepository: audit,
      principalResolver: resolverFor(),
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/vital-signs",
      headers: { ...headers, "idempotency-key": "vital-fail-1" },
      payload: vitalSignPayload,
    });

    expect(response.statusCode).toBe(404);
    expect(callOrder).toEqual(["audit:ATTEMPTED", "audit:FAILED"]);
    expect(audit.append).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        action: "VITAL_SIGN_CREATE",
        outcome: "FAILED",
        failureCode: "ENCOUNTER_NOT_FOUND",
        operationId: expect.stringMatching(/^[a-f0-9]{64}$/u),
      }),
    );
  });

  it("records OUTCOME_UNKNOWN instead of FAILED when the gateway failure is retryable", async () => {
    const gateway = gatewayStub();
    gateway.recordVitalSign.mockRejectedValue(
      new AppError(
        503,
        "CLINICAL_PLATFORM_UNAVAILABLE",
        "临床数据平台尚未就绪。",
        true,
      ),
    );
    const audit = auditRepository();
    const app = buildApp({
      clinicalGateway: gateway,
      clinicalAuditOperationKey: AUDIT_OPERATION_KEY,
      clinicalRecordAuditRepository: audit,
      principalResolver: resolverFor(),
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/vital-signs",
      headers: { ...headers, "idempotency-key": "vital-unknown-1" },
      payload: vitalSignPayload,
    });

    expect(response.statusCode).toBe(503);
    expect(audit.append).toHaveBeenCalledTimes(2);
    expect(audit.append).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        action: "VITAL_SIGN_CREATE",
        outcome: "OUTCOME_UNKNOWN",
        failureCode: "CLINICAL_PLATFORM_UNAVAILABLE",
      }),
    );
  });

  it("fails closed before the allergy read when the ATTEMPTED audit append rejects", async () => {
    const gateway = gatewayStub();
    const audit = auditRepository();
    audit.append.mockRejectedValue(new Error("audit storage unavailable"));
    const app = buildApp({
      clinicalGateway: gateway,
      clinicalAuditOperationKey: AUDIT_OPERATION_KEY,
      clinicalRecordAuditRepository: audit,
      principalResolver: resolverFor(),
    });
    const response = await app.inject({
      method: "GET",
      url: "/v1/patients/patient-1/allergies",
      headers,
    });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: { code: "CLINICAL_AUDIT_WRITE_FAILED", retryable: true },
    });
    expect(gateway.listPatientAllergies).not.toHaveBeenCalled();
  });

  it("derives distinct operationIds for distinct idempotency keys", async () => {
    const gateway = gatewayStub();
    const audit = auditRepository();
    const app = buildApp({
      clinicalGateway: gateway,
      clinicalAuditOperationKey: AUDIT_OPERATION_KEY,
      clinicalRecordAuditRepository: audit,
      principalResolver: resolverFor(),
    });
    for (const suffix of ["a", "b"]) {
      const response = await app.inject({
        method: "POST",
        url: "/v1/vital-signs",
        headers: {
          ...headers,
          "idempotency-key": "stable-op-key-1" + suffix,
        },
        payload: vitalSignPayload,
      });
      expect(response.statusCode).toBe(200);
    }
    const attemptedCalls = audit.append.mock.calls.filter(
      (call) => call[0].outcome === "ATTEMPTED",
    );
    expect(attemptedCalls).toHaveLength(2);
    expect(attemptedCalls[0][0].operationId).not.toBe(
      attemptedCalls[1][0].operationId,
    );
  });
});
