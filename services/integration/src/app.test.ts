import { afterEach, describe, expect, it, vi } from "vitest";
import { InMemoryErpNextInventoryWriter } from "./adapters/erpnext/in-memory-erpnext-inventory-writer.js";
import type { AuthenticatedPrincipal } from "./domain/authorization.js";
import type { ClinicalGateway } from "./ports/clinical-gateway.js";
import type { DrugCatalogReader } from "./ports/drug-catalog-reader.js";
import type { EncounterNoteRepository } from "./ports/encounter-note-repository.js";
import type { ErpNextBillingWriter } from "./ports/erpnext-billing-writer.js";
import type { InventoryStatusReader } from "./ports/inventory-status-reader.js";
import type { PatientConfirmationAuditRepository } from "./ports/patient-confirmation-audit-repository.js";
import type { PatientConfirmationGate } from "./ports/patient-confirmation-gate.js";
import type { PrescriptionDraftRepository } from "./ports/prescription-draft-repository.js";
import type { PrincipalResolver } from "./ports/principal-resolver.js";
import { buildApp } from "./app.js";

const apps: ReturnType<typeof buildApp>[] = [];

function createGateway(
  overrides: Partial<ClinicalGateway> = {},
): ClinicalGateway {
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

function doctorPrincipal(
  overrides: Partial<AuthenticatedPrincipal> = {},
): AuthenticatedPrincipal {
  const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };

  return {
    id: "doctor-1",
    roleAssignments: [{ role: "DOCTOR", ...scope, active: true }],
    clinicMemberships: [{ ...scope, active: true }],
    clinicalQualifications: [{ type: "PHYSICIAN", ...scope, active: true }],
    ...overrides,
  };
}

const doctor: PrincipalResolver = {
  resolve: vi.fn().mockResolvedValue(doctorPrincipal()),
};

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

  it("fails closed when the clinical gateway exists but identity runtime is unsafe", async () => {
    const app = buildApp({
      clinicalGateway: createGateway(),
      runtimeResolverMode: "production_verified",
      protectedTrafficReady: false,
    });
    apps.push(app);

    const response = await app.inject({ method: "GET", url: "/health/ready" });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      status: "not_ready",
      checks: {
        clinicalPlatform: "configured",
        identityRuntime: "production_verified",
      },
    });
  });

  it("reports ready after the clinical gateway probe succeeds", async () => {
    const app = buildApp({
      clinicalGateway: createGateway(),
      principalResolver: doctor,
      runtimeResolverMode: "test_injected",
      protectedTrafficReady: true,
    });
    apps.push(app);

    const response = await app.inject({ method: "GET", url: "/health/ready" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      status: "ok",
      checks: {
        clinicalPlatform: "ok",
        identityRuntime: "test_injected",
        erpPlatform: "unconfigured",
        clinicErpHttp: "unconfigured",
        clinicalWriteStores: "unconfigured",
        patientConfirmation: "unconfigured",
        todayBoard: "unconfigured",
      },
    });
  });

  it("reports ERP REST as configured without blocking clinical readiness", async () => {
    const app = buildApp({
      clinicalGateway: createGateway(),
      principalResolver: doctor,
      runtimeResolverMode: "test_injected",
      protectedTrafficReady: true,
      erpNextInventoryWriter: new InMemoryErpNextInventoryWriter(),
      erpNextBillingWriter: {
        postInvoice: vi.fn(),
        queryInvoice: vi.fn(),
        postPayment: vi.fn(),
        queryPayment: vi.fn(),
        postRefund: vi.fn(),
        queryRefund: vi.fn(),
        voidInvoice: vi.fn(),
        queryDailyClose: vi.fn(),
      } as unknown as ErpNextBillingWriter,
    });
    apps.push(app);

    const response = await app.inject({ method: "GET", url: "/health/ready" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      status: "ok",
      checks: {
        clinicalPlatform: "ok",
        erpPlatform: "configured",
        clinicErpHttp: "unconfigured",
        clinicalWriteStores: "unconfigured",
        patientConfirmation: "unconfigured",
        todayBoard: "unconfigured",
      },
    });
  });

  it("reports clinic ERP HTTP runtime as configured when assembled", async () => {
    const app = buildApp({
      clinicalGateway: createGateway(),
      principalResolver: doctor,
      runtimeResolverMode: "test_injected",
      protectedTrafficReady: true,
      clinicErpHttpRuntime: "configured",
    });
    apps.push(app);
    const response = await app.inject({ method: "GET", url: "/health/ready" });
    expect(response.statusCode).toBe(200);
    expect(response.json().checks.clinicErpHttp).toBe("configured");
  });

  it("reports clinical write stores as configured when assembled", async () => {
    const app = buildApp({
      clinicalGateway: createGateway(),
      principalResolver: doctor,
      runtimeResolverMode: "test_injected",
      protectedTrafficReady: true,
      encounterNoteRepository: {} as EncounterNoteRepository,
      prescriptionDraftRepository: {} as PrescriptionDraftRepository,
      drugCatalogReader: {} as DrugCatalogReader,
      inventoryStatusReader: {} as InventoryStatusReader,
    });
    apps.push(app);
    const response = await app.inject({ method: "GET", url: "/health/ready" });
    expect(response.statusCode).toBe(200);
    expect(response.json().checks.clinicalWriteStores).toBe("configured");
  });

  it("keeps clinical write stores unconfigured when any store is missing", async () => {
    const app = buildApp({
      clinicalGateway: createGateway(),
      principalResolver: doctor,
      runtimeResolverMode: "test_injected",
      protectedTrafficReady: true,
      encounterNoteRepository: {} as EncounterNoteRepository,
      prescriptionDraftRepository: {} as PrescriptionDraftRepository,
      drugCatalogReader: {} as DrugCatalogReader,
    });
    apps.push(app);
    const response = await app.inject({ method: "GET", url: "/health/ready" });
    expect(response.statusCode).toBe(200);
    expect(response.json().checks.clinicalWriteStores).toBe("unconfigured");
  });

  it("reports patient confirmation as configured when assembled", async () => {
    const app = buildApp({
      clinicalGateway: createGateway(),
      principalResolver: doctor,
      runtimeResolverMode: "test_injected",
      protectedTrafficReady: true,
      patientConfirmationGate: {
        withAuditTransaction: vi.fn(),
      } as unknown as PatientConfirmationGate,
      patientConfirmationAuditRepository:
        {} as PatientConfirmationAuditRepository,
    });
    apps.push(app);
    const response = await app.inject({ method: "GET", url: "/health/ready" });
    expect(response.statusCode).toBe(200);
    expect(response.json().checks.patientConfirmation).toBe("configured");
  });

  it("reports today board as configured when assembled", async () => {
    const app = buildApp({
      clinicalGateway: createGateway(),
      principalResolver: doctor,
      runtimeResolverMode: "test_injected",
      protectedTrafficReady: true,
      todayBoardRuntime: "configured",
    });
    apps.push(app);
    const response = await app.inject({ method: "GET", url: "/health/ready" });
    expect(response.statusCode).toBe(200);
    expect(response.json().checks.todayBoard).toBe("configured");
  });

  it("keeps today board unconfigured until the durable runtime is assembled", async () => {
    const app = buildApp({
      clinicalGateway: createGateway(),
      principalResolver: doctor,
      runtimeResolverMode: "test_injected",
      protectedTrafficReady: true,
    });
    apps.push(app);
    const response = await app.inject({ method: "GET", url: "/health/ready" });
    expect(response.statusCode).toBe(200);
    expect(response.json().checks.todayBoard).toBe("unconfigured");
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
      principalResolver: doctor,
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
    const app = buildApp({
      clinicalGateway: createGateway(),
      principalResolver: doctor,
    });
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
    const app = buildApp({
      clinicalGateway: createGateway(),
      principalResolver: doctor,
    });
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

  it("creates a patient only after server-side authorization", async () => {
    const registerPatient = vi.fn().mockResolvedValue({
      id: "patient-7",
      displayName: "李四",
      matchedBy: [],
      requiresHumanConfirmation: true,
    });
    const app = buildApp({
      clinicalGateway: createGateway({ registerPatient }),
      principalResolver: doctor,
    });
    apps.push(app);

    const response = await app.inject({
      method: "POST",
      url: "/v1/patients",
      headers: {
        ...contextHeaders,
        "idempotency-key": "patient-request-7",
      },
      payload: { name: "李四" },
    });

    expect(response.statusCode).toBe(200);
    expect(registerPatient).toHaveBeenCalledWith(
      { tenantId: "tenant-a", clinicId: "clinic-a" },
      { name: "李四" },
      "patient-request-7",
    );
  });

  it("creates a direct encounter without requiring an appointment", async () => {
    const startEncounter = vi.fn().mockResolvedValue({
      id: "encounter-8",
      patientId: "patient-7",
      status: "in-progress",
      startedAt: "2026-08-13T00:00:00.000Z",
    });
    const appOptions: Parameters<typeof buildApp>[0] = {
      clinicalGateway: createGateway({ startEncounter }),
      principalResolver: doctor,
      patientConfirmationGate: {
        withAuditTransaction: async (work) =>
          work(
            appOptions.patientConfirmationGate!,
            appOptions.patientConfirmationAuditRepository!,
          ),
        issue: vi.fn(),
        bindToEncounter: vi.fn().mockResolvedValue(undefined),
        attachBoundEncounter: vi.fn().mockResolvedValue(undefined),
        findBoundEncounter: vi.fn().mockResolvedValue(false),
      },
      patientConfirmationAuditRepository: {
        recordConfirmation: vi.fn(),
        recordEncounterBinding: vi.fn().mockResolvedValue(undefined),
      },
    };
    const app = buildApp(appOptions);
    apps.push(app);

    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters",
      headers: {
        ...contextHeaders,
        "idempotency-key": "encounter-request-8",
      },
      payload: {
        patientId: "patient-7",
        confirmationId: "123e4567-e89b-42d3-a456-426614174000",
      },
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

  it("denies every patient workflow action before the clinical gateway is called", async () => {
    const clinicalGateway = createGateway();
    const authorizationService = {
      authorize: vi.fn().mockReturnValue({
        outcome: "DENY" as const,
        reason: "CLINIC_MEMBERSHIP_REQUIRED" as const,
      }),
    };
    const app = buildApp({
      clinicalGateway,
      principalResolver: doctor,
      authorizationService,
    });
    apps.push(app);

    for (const request of [
      {
        method: "GET" as const,
        url: "/v1/patients/search?name=张三",
        headers: contextHeaders,
      },
      {
        method: "POST" as const,
        url: "/v1/patients",
        headers: { ...contextHeaders, "idempotency-key": "patient-deny-1" },
        payload: { name: "张三" },
      },
      {
        method: "POST" as const,
        url: "/v1/patients/patient-1/confirm",
        headers: {
          ...contextHeaders,
          "idempotency-key": "patient-confirm-deny-1",
        },
      },
      {
        method: "POST" as const,
        url: "/v1/encounters",
        headers: { ...contextHeaders, "idempotency-key": "encounter-deny-1" },
        payload: { patientId: "patient-1" },
      },
    ]) {
      const response = await app.inject(request);
      expect(response.statusCode).toBe(403);
      expect(response.json()).toMatchObject({
        error: { code: "CLINICAL_ACCESS_FORBIDDEN" },
      });
    }

    expect(authorizationService.authorize).toHaveBeenNthCalledWith(1, {
      principal: doctorPrincipal(),
      action: "PATIENT_SEARCH",
      resourceScope: { tenantId: "tenant-a", clinicId: "clinic-a" },
    });
    expect(authorizationService.authorize).toHaveBeenNthCalledWith(2, {
      principal: doctorPrincipal(),
      action: "PATIENT_CREATE",
      resourceScope: { tenantId: "tenant-a", clinicId: "clinic-a" },
    });
    expect(authorizationService.authorize).toHaveBeenNthCalledWith(3, {
      principal: doctorPrincipal(),
      action: "PATIENT_CONFIRM_EXISTING",
      resourceScope: { tenantId: "tenant-a", clinicId: "clinic-a" },
    });
    expect(authorizationService.authorize).toHaveBeenNthCalledWith(4, {
      principal: doctorPrincipal(),
      action: "ENCOUNTER_CREATE",
      resourceScope: { tenantId: "tenant-a", clinicId: "clinic-a" },
    });
    expect(clinicalGateway.searchPatientCandidates).not.toHaveBeenCalled();
    expect(clinicalGateway.registerPatient).not.toHaveBeenCalled();
    expect(clinicalGateway.getPatientCandidate).not.toHaveBeenCalled();
    expect(clinicalGateway.startEncounter).not.toHaveBeenCalled();
  });

  it("denies every patient workflow action when trusted clinic membership is absent", async () => {
    const clinicalGateway = createGateway();
    const app = buildApp({
      clinicalGateway,
      principalResolver: {
        resolve: vi
          .fn()
          .mockResolvedValue(doctorPrincipal({ clinicMemberships: [] })),
      },
    });
    apps.push(app);

    for (const request of [
      {
        method: "GET" as const,
        url: "/v1/patients/search?name=张三",
        headers: contextHeaders,
      },
      {
        method: "POST" as const,
        url: "/v1/patients",
        headers: { ...contextHeaders, "idempotency-key": "patient-member-1" },
        payload: { name: "张三" },
      },
      {
        method: "POST" as const,
        url: "/v1/encounters",
        headers: {
          ...contextHeaders,
          "idempotency-key": "encounter-member-1",
        },
        payload: { patientId: "patient-1" },
      },
    ]) {
      const response = await app.inject(request);
      expect(response.statusCode).toBe(403);
      expect(response.json()).toMatchObject({
        error: { code: "CLINICAL_ACCESS_FORBIDDEN" },
      });
    }

    expect(clinicalGateway.searchPatientCandidates).not.toHaveBeenCalled();
    expect(clinicalGateway.registerPatient).not.toHaveBeenCalled();
    expect(clinicalGateway.startEncounter).not.toHaveBeenCalled();
  });

  it("denies a browser-requested scope outside the trusted principal membership", async () => {
    const clinicalGateway = createGateway();
    const trustedScope = { tenantId: "tenant-b", clinicId: "clinic-a" };
    const app = buildApp({
      clinicalGateway,
      principalResolver: {
        resolve: vi.fn().mockResolvedValue({
          id: "doctor-1",
          roleAssignments: [{ role: "DOCTOR", ...trustedScope, active: true }],
          clinicMemberships: [{ ...trustedScope, active: true }],
          clinicalQualifications: [
            { type: "PHYSICIAN", ...trustedScope, active: true },
          ],
        }),
      },
    });
    apps.push(app);

    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters",
      headers: { ...contextHeaders, "idempotency-key": "encounter-scope-1" },
      payload: { patientId: "patient-1" },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({
      error: { code: "CLINICAL_ACCESS_FORBIDDEN" },
    });
    expect(clinicalGateway.startEncounter).not.toHaveBeenCalled();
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
