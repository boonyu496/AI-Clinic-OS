import { describe, expect, it, vi } from "vitest";
import { buildApp } from "../app.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

const headers = {
  "x-tenant-id": "tenant-a",
  "x-clinic-id": "clinic-a",
};

function doctorPrincipal(
  scope = { tenantId: "tenant-a", clinicId: "clinic-a" },
): AuthenticatedPrincipal {
  return {
    id: "doctor-1",
    authenticationIssuer: "https://idp.example.test",
    authenticationSessionId: "oidc-session:doctor-1",
    authenticationExpiresAt: new Date("2026-08-24T23:59:59.000Z"),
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
      observedAt: "2026-08-24T10:00:00.000Z",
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
  observedAt: "2026-08-24T10:00:00.000Z",
};

const allergyPayload = {
  patientId: "patient-1",
  substance: "sulfamethoxazole",
  criticality: "high",
  reaction: "urticaria",
};

describe("clinical record routes (vitals/allergies, ACI-0114)", () => {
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

  it("records a vital sign through the gateway and forwards the idempotency key", async () => {
    const gateway = gatewayStub();
    const app = buildApp({
      clinicalGateway: gateway,
      principalResolver: resolverFor(),
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/vital-signs",
      headers: { ...headers, "idempotency-key": "vital-key-2" },
      payload: vitalSignPayload,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      data: {
        vitalSign: {
          id: "observation-1",
          patientId: "patient-1",
          code: "heart-rate",
          value: 72,
          unit: "bpm",
        },
      },
    });
    expect(response.json().correlationId).toBeTruthy();
    expect(gateway.recordVitalSign).toHaveBeenCalledWith(
      { tenantId: "tenant-a", clinicId: "clinic-a" },
      vitalSignPayload,
      "vital-key-2",
    );
  });

  it("rejects a missing patientId on vital sign write with 400 without calling the gateway", async () => {
    const gateway = gatewayStub();
    const app = buildApp({
      clinicalGateway: gateway,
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
  });

  it("rejects a missing idempotency key on allergy write with 400 without calling the gateway", async () => {
    const gateway = gatewayStub();
    const app = buildApp({
      clinicalGateway: gateway,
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
  });

  it("records an allergy through the gateway and forwards the idempotency key", async () => {
    const gateway = gatewayStub();
    const app = buildApp({
      clinicalGateway: gateway,
      principalResolver: resolverFor(),
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/allergies",
      headers: { ...headers, "idempotency-key": "allergy-key-1" },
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
      "allergy-key-1",
    );
  });

  it("reads a patient's allergy list back through the gateway", async () => {
    const gateway = gatewayStub();
    const app = buildApp({
      clinicalGateway: gateway,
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
  });

  it("denies a cross-tenant clinician with 403 without calling the gateway", async () => {
    const gateway = gatewayStub();
    const app = buildApp({
      clinicalGateway: gateway,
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
  });
});
