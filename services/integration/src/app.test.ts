import { afterEach, describe, expect, it, vi } from "vitest";
import type { ClinicalGateway } from "./ports/clinical-gateway.js";
import { buildApp } from "./app.js";

const apps: ReturnType<typeof buildApp>[] = [];

function createGateway(
  overrides: Partial<ClinicalGateway> = {},
): ClinicalGateway {
  return {
    checkReady: vi.fn().mockResolvedValue(undefined),
    searchPatientCandidates: vi.fn().mockResolvedValue([]),
    registerPatient: vi.fn().mockResolvedValue({
      id: "patient-1",
      displayName: "张三",
      matchedBy: [],
      requiresHumanConfirmation: true,
    }),
    startEncounter: vi.fn().mockResolvedValue({
      id: "encounter-1",
      patientId: "patient-1",
      status: "in-progress",
      startedAt: "2026-08-13T00:00:00.000Z",
    }),
    getEncounter: vi.fn().mockResolvedValue({
      id: "encounter-1",
      patientId: "patient-1",
      status: "in-progress",
      startedAt: "2026-08-13T00:00:00.000Z",
    }),
    getDoctorWorkspace: vi.fn().mockResolvedValue({
      patient: {
        id: "patient-1",
        displayName: "张三",
        identityConfirmation: "not-recorded",
      },
      currentEncounter: {
        id: "encounter-1",
        patientId: "patient-1",
        status: "in-progress",
        startedAt: "2026-08-13T00:00:00.000Z",
      },
      clinicId: "clinic-a",
      history: [],
    }),
    ...overrides,
  };
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map(async (app) => app.close()));
});

describe("integration health", () => {
  it("returns liveness independently from platform configuration", async () => {
    const app = buildApp();
    apps.push(app);

    const response = await app.inject({ method: "GET", url: "/health/live" });

    expect(response.statusCode).toBe(200);
    expect(response.headers["x-correlation-id"]).toMatch(/^[0-9a-f-]{36}$/);
    expect(response.json()).toMatchObject({
      service: "clinic-integration",
      status: "ok",
      version: "0.2.0",
      correlationId: response.headers["x-correlation-id"],
    });
  });

  it("reports not ready when Medplum is unconfigured", async () => {
    const app = buildApp();
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/health/ready",
      headers: { "x-correlation-id": "test-request-42" },
    });

    expect(response.statusCode).toBe(503);
    expect(response.headers["x-correlation-id"]).toBe("test-request-42");
    expect(response.json()).toMatchObject({
      status: "not_ready",
      correlationId: "test-request-42",
      checks: { clinicalPlatform: "unconfigured" },
    });
  });

  it("reports ready after the clinical gateway probe succeeds", async () => {
    const app = buildApp({ clinicalGateway: createGateway() });
    apps.push(app);

    const response = await app.inject({ method: "GET", url: "/health/ready" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      status: "ok",
      checks: { clinicalPlatform: "ok" },
    });
  });

  it("replaces an unsafe correlation id", async () => {
    const app = buildApp();
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/health/live",
      headers: { "x-correlation-id": "contains whitespace" },
    });

    expect(response.headers["x-correlation-id"]).not.toBe(
      "contains whitespace",
    );
    expect(response.headers["x-correlation-id"]).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe("patient and direct encounter API", () => {
  const contextHeaders = {
    "x-tenant-id": "tenant-a",
    "x-clinic-id": "clinic-a",
  };

  it("returns only human-confirmed patient candidates", async () => {
    const searchPatientCandidates = vi.fn().mockResolvedValue([
      {
        id: "patient-1",
        displayName: "张三",
        maskedPhone: "138****8821",
        matchedBy: ["name", "phone"],
        requiresHumanConfirmation: true,
      },
    ]);
    const app = buildApp({
      clinicalGateway: createGateway({ searchPatientCandidates }),
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/patients/search?name=张三&phone=13800008821",
      headers: contextHeaders,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      data: {
        requiresHumanConfirmation: true,
        candidates: [
          {
            id: "patient-1",
            maskedPhone: "138****8821",
            requiresHumanConfirmation: true,
          },
        ],
      },
    });
    expect(searchPatientCandidates).toHaveBeenCalledWith(
      { tenantId: "tenant-a", clinicId: "clinic-a" },
      { name: "张三", phone: "13800008821" },
    );
  });

  it("rejects an empty patient search", async () => {
    const app = buildApp({ clinicalGateway: createGateway() });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/patients/search",
      headers: contextHeaders,
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      error: { code: "VALIDATION_ERROR", retryable: false },
    });
  });

  it("requires an idempotency key for patient creation", async () => {
    const app = buildApp({ clinicalGateway: createGateway() });
    apps.push(app);

    const response = await app.inject({
      method: "POST",
      url: "/v1/patients",
      headers: contextHeaders,
      payload: { name: "张三" },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      error: { code: "VALIDATION_ERROR" },
    });
  });

  it("creates a direct encounter without requiring an appointment", async () => {
    const startEncounter = vi.fn().mockResolvedValue({
      id: "encounter-8",
      patientId: "patient-7",
      status: "in-progress",
      startedAt: "2026-08-13T00:00:00.000Z",
    });
    const app = buildApp({
      clinicalGateway: createGateway({ startEncounter }),
    });
    apps.push(app);

    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters",
      headers: {
        ...contextHeaders,
        "idempotency-key": "encounter-request-8",
      },
      payload: { patientId: "patient-7" },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      data: {
        encounter: {
          id: "encounter-8",
          patientId: "patient-7",
          status: "in-progress",
        },
      },
    });
    expect(startEncounter).toHaveBeenCalledWith(
      { tenantId: "tenant-a", clinicId: "clinic-a" },
      "patient-7",
      "encounter-request-8",
    );
  });

  it("keeps patient APIs closed when Medplum is unconfigured", async () => {
    const app = buildApp();
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/patients/search?name=张三",
      headers: contextHeaders,
    });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: {
        code: "CLINICAL_PLATFORM_UNCONFIGURED",
        retryable: false,
      },
    });
  });
});
