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
  startEncounter: ReturnType<typeof vi.fn>;
} {
  return {
    checkReady: vi.fn().mockResolvedValue(undefined),
    searchPatientCandidates: vi.fn(),
    registerPatient: vi.fn(),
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

describe("encounter routes (Quick Visit one-click creation, ACI-0113)", () => {
  it("fails closed with 503 when the clinical platform is unconfigured", async () => {
    const app = buildApp({ principalResolver: resolverFor() });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters",
      headers,
      payload: { patientId: "patient-1" },
    });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: { code: "CLINICAL_PLATFORM_UNCONFIGURED" },
    });
  });

  it("fails closed with 503 when the identity boundary is unconfigured", async () => {
    const app = buildApp({ clinicalGateway: gatewayStub() });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters",
      headers,
      payload: { patientId: "patient-1" },
    });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: { code: "CLINICAL_IDENTITY_UNCONFIGURED" },
    });
  });

  it("creates a Quick Visit encounter without any appointment and forwards the idempotency key", async () => {
    const gateway = gatewayStub();
    const app = buildApp({
      clinicalGateway: gateway,
      principalResolver: resolverFor(),
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters",
      headers: { ...headers, "idempotency-key": "encounter-key-1" },
      payload: { patientId: "patient-1" },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      data: {
        encounter: {
          id: "encounter-1",
          patientId: "patient-1",
          status: "in-progress",
        },
      },
    });
    expect(response.json().correlationId).toBeTruthy();
    expect(gateway.startEncounter).toHaveBeenCalledWith(
      { tenantId: "tenant-a", clinicId: "clinic-a" },
      "patient-1",
      "encounter-key-1",
    );
  });

  it("rejects a missing patientId with 400 without calling the gateway", async () => {
    const gateway = gatewayStub();
    const app = buildApp({
      clinicalGateway: gateway,
      principalResolver: resolverFor(),
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters",
      headers: { ...headers, "idempotency-key": "encounter-key-2" },
      payload: {},
    });

    expect(response.statusCode).toBe(400);
    expect(gateway.startEncounter).not.toHaveBeenCalled();
  });

  it("rejects a missing idempotency key with 400 without calling the gateway", async () => {
    const gateway = gatewayStub();
    const app = buildApp({
      clinicalGateway: gateway,
      principalResolver: resolverFor(),
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters",
      headers,
      payload: { patientId: "patient-1" },
    });

    expect(response.statusCode).toBe(400);
    expect(gateway.startEncounter).not.toHaveBeenCalled();
  });

  it("replays the same encounter for a repeated Quick Visit with the same idempotency key", async () => {
    const gateway = gatewayStub();
    const app = buildApp({
      clinicalGateway: gateway,
      principalResolver: resolverFor(),
    });
    const first = await app.inject({
      method: "POST",
      url: "/v1/encounters",
      headers: { ...headers, "idempotency-key": "encounter-replay-1" },
      payload: { patientId: "patient-1" },
    });
    const second = await app.inject({
      method: "POST",
      url: "/v1/encounters",
      headers: { ...headers, "idempotency-key": "encounter-replay-1" },
      payload: { patientId: "patient-1" },
    });

    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);
    expect(first.json().data.encounter.id).toBe("encounter-1");
    expect(second.json().data.encounter.id).toBe("encounter-1");
    expect(gateway.startEncounter).toHaveBeenCalledTimes(2);
    expect(gateway.startEncounter).toHaveBeenNthCalledWith(
      1,
      { tenantId: "tenant-a", clinicId: "clinic-a" },
      "patient-1",
      "encounter-replay-1",
    );
    expect(gateway.startEncounter).toHaveBeenNthCalledWith(
      2,
      { tenantId: "tenant-a", clinicId: "clinic-a" },
      "patient-1",
      "encounter-replay-1",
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
      url: "/v1/encounters",
      headers: { ...headers, "idempotency-key": "encounter-cross-1" },
      payload: { patientId: "patient-1" },
    });

    expect(response.statusCode).toBe(403);
    expect(gateway.startEncounter).not.toHaveBeenCalled();
  });
});
