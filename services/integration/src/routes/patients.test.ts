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
  searchPatientCandidates: ReturnType<typeof vi.fn>;
  registerPatient: ReturnType<typeof vi.fn>;
  startEncounter: ReturnType<typeof vi.fn>;
} {
  return {
    checkReady: vi.fn().mockResolvedValue(undefined),
    searchPatientCandidates: vi.fn().mockResolvedValue([
      {
        id: "patient-1",
        displayName: "张三",
        maskedPhone: "138****0000",
        matchedBy: ["name"],
        requiresHumanConfirmation: true,
      },
    ]),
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
      startedAt: "2026-08-24T10:00:00.000Z",
    }),
    getEncounter: vi.fn(),
    getDoctorWorkspace: vi.fn(),
    recordVitalSign: vi.fn(),
    listPatientAllergies: vi.fn(),
    recordAllergy: vi.fn(),
  };
}

describe("patients routes (early prototype vertical slice)", () => {
  it("fails closed with 503 when the clinical platform is unconfigured", async () => {
    const app = buildApp({ principalResolver: resolverFor() });
    const response = await app.inject({
      method: "GET",
      url: "/v1/patients/search?name=%E5%BC%A0%E4%B8%89",
      headers,
    });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: { code: "CLINICAL_PLATFORM_UNCONFIGURED" },
    });
  });

  it("fails closed with 503 when the identity boundary is unconfigured", async () => {
    const app = buildApp({ clinicalGateway: gatewayStub() });
    const response = await app.inject({
      method: "GET",
      url: "/v1/patients/search?name=%E5%BC%A0%E4%B8%89",
      headers,
    });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: { code: "CLINICAL_IDENTITY_UNCONFIGURED" },
    });
  });

  it("returns evidence-based candidates that always require human confirmation", async () => {
    const gateway = gatewayStub();
    const app = buildApp({
      clinicalGateway: gateway,
      principalResolver: resolverFor(),
    });
    const response = await app.inject({
      method: "GET",
      url: "/v1/patients/search?name=%E5%BC%A0%E4%B8%89",
      headers,
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.data.requiresHumanConfirmation).toBe(true);
    expect(body.data.candidates[0]).toMatchObject({
      id: "patient-1",
      displayName: "张三",
      matchedBy: ["name"],
      requiresHumanConfirmation: true,
    });
    expect(body.correlationId).toBeTruthy();
    expect(gateway.searchPatientCandidates).toHaveBeenCalledWith(
      { tenantId: "tenant-a", clinicId: "clinic-a" },
      { name: "张三" },
    );
  });

  it("rejects a search without any criterion with 400", async () => {
    const app = buildApp({
      clinicalGateway: gatewayStub(),
      principalResolver: resolverFor(),
    });
    const response = await app.inject({
      method: "GET",
      url: "/v1/patients/search",
      headers,
    });
    expect(response.statusCode).toBe(400);
  });

  it("denies cross-tenant access server-side", async () => {
    const app = buildApp({
      clinicalGateway: gatewayStub(),
      principalResolver: resolverFor(
        doctorPrincipal({ tenantId: "tenant-a", clinicId: "clinic-a" }),
      ),
    });
    const response = await app.inject({
      method: "GET",
      url: "/v1/patients/search?name=%E5%BC%A0%E4%B8%89",
      headers: {
        "x-tenant-id": "tenant-b",
        "x-clinic-id": "clinic-a",
      },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({
      error: { code: "CLINICAL_ACCESS_FORBIDDEN" },
    });
  });

  it("registers a patient only with an idempotency key and forwards it", async () => {
    const gateway = gatewayStub();
    const app = buildApp({
      clinicalGateway: gateway,
      principalResolver: resolverFor(),
    });

    const missing = await app.inject({
      method: "POST",
      url: "/v1/patients",
      headers,
      payload: { name: "李四" },
    });
    expect(missing.statusCode).toBe(400);
    expect(gateway.registerPatient).not.toHaveBeenCalled();

    const ok = await app.inject({
      method: "POST",
      url: "/v1/patients",
      headers: { ...headers, "idempotency-key": "reg-key-0001" },
      payload: { name: "李四", gender: "male" },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().data.patient).toMatchObject({ id: "patient-new" });
    expect(gateway.registerPatient).toHaveBeenCalledWith(
      { tenantId: "tenant-a", clinicId: "clinic-a" },
      { name: "李四", gender: "male" },
      "reg-key-0001",
    );
  });

  it("rejects an invalid registration payload with 400", async () => {
    const gateway = gatewayStub();
    const app = buildApp({
      clinicalGateway: gateway,
      principalResolver: resolverFor(),
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/patients",
      headers: { ...headers, "idempotency-key": "reg-key-0002" },
      payload: { gender: "male" },
    });
    expect(response.statusCode).toBe(400);
    expect(gateway.registerPatient).not.toHaveBeenCalled();
  });

  it("starts a Quick Visit encounter without any appointment prerequisite", async () => {
    const gateway = gatewayStub();
    const app = buildApp({
      clinicalGateway: gateway,
      principalResolver: resolverFor(),
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters",
      headers: { ...headers, "idempotency-key": "visit-key-0001" },
      payload: { patientId: "patient-1" },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().data.encounter).toMatchObject({
      patientId: "patient-1",
      status: "in-progress",
    });
    expect(gateway.startEncounter).toHaveBeenCalledWith(
      { tenantId: "tenant-a", clinicId: "clinic-a" },
      "patient-1",
      "visit-key-0001",
    );
  });

  it("rejects an encounter request without a valid patient id with 400", async () => {
    const gateway = gatewayStub();
    const app = buildApp({
      clinicalGateway: gateway,
      principalResolver: resolverFor(),
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters",
      headers: { ...headers, "idempotency-key": "visit-key-0002" },
      payload: {},
    });
    expect(response.statusCode).toBe(400);
    expect(gateway.startEncounter).not.toHaveBeenCalled();
  });
});
