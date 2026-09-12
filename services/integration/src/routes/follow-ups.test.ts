import { describe, expect, it, vi } from "vitest";
import { buildApp } from "../app.js";
import type { FollowUpSummary } from "../domain/follow-up.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";

const patient = {
  id: "patient-1",
  displayName: "合成患者一",
  maskedPhone: "138****0001",
  matchedBy: [] as [],
  requiresHumanConfirmation: true as const,
};

const requested: FollowUpSummary = {
  id: "follow-up-1",
  patient,
  encounterId: "encounter-1",
  status: "requested",
  dueAt: "2026-09-13T01:00:00.000Z",
  reasonCode: "RESULT_REVIEW",
  version: "1",
};

function gateway(overrides: Partial<ClinicalGateway> = {}): ClinicalGateway {
  return {
    checkReady: vi.fn(),
    searchPatientCandidates: vi.fn().mockResolvedValue([]),
    getPatientCandidate: vi.fn().mockResolvedValue(patient),
    registerPatient: vi.fn().mockResolvedValue(patient),
    startEncounter: vi.fn(),
    getEncounter: vi.fn().mockResolvedValue({
      id: "encounter-1",
      patientId: "patient-1",
      status: "in-progress",
      startedAt: "2026-09-12T00:00:00.000Z",
    }),
    getDoctorWorkspace: vi.fn(),
    listFollowUps: vi.fn().mockResolvedValue([requested]),
    createFollowUp: vi.fn().mockResolvedValue(requested),
    getFollowUp: vi.fn().mockResolvedValue(requested),
    transitionFollowUp: vi.fn().mockImplementation(async (input) => ({
      ...requested,
      status: input.targetStatus,
      version: "2",
      ...(input.cancellationCode
        ? { cancellationCode: input.cancellationCode }
        : {}),
    })),
    ...overrides,
  };
}

function dependencies(
  overrides: {
    gateway?: ClinicalGateway;
    auditAppend?: ReturnType<typeof vi.fn>;
    role?: "DOCTOR" | "NURSE" | "CLINIC_ADMIN" | "PLATFORM_ADMIN";
  } = {},
) {
  const auditAppend =
    overrides.auditAppend ?? vi.fn().mockResolvedValue(undefined);
  const clinicalGateway = overrides.gateway ?? gateway();
  return {
    options: {
      followUpModuleEnabled: true,
      clinicalGateway,
      principalResolver: {
        resolve: vi.fn().mockResolvedValue({
          id: "staff-1",
          roleAssignments: [
            {
              role: overrides.role ?? "NURSE",
              tenantId: "ten-a",
              clinicId: "cli-a",
              active: true,
            },
          ],
          clinicMemberships: [
            { tenantId: "ten-a", clinicId: "cli-a", active: true },
          ],
          clinicalQualifications: [],
        }),
      },
      followUpAuditRepository: { append: auditAppend },
      now: () => new Date("2026-09-12T00:00:00.000Z"),
    },
    auditAppend,
    clinicalGateway,
  };
}

const headers = {
  "x-tenant-id": "ten-a",
  "x-clinic-id": "cli-a",
  "idempotency-key": "follow-up-request-1",
};

describe("follow-up routes", () => {
  it("keeps the optional module disabled by default", async () => {
    const app = buildApp();
    const response = await app.inject({
      method: "GET",
      url: "/v1/follow-ups?date=2026-09-13",
      headers,
    });
    expect(response.statusCode).toBe(503);
    expect(response.json().error.code).toBe("FOLLOW_UP_MODULE_DISABLED");
    await app.close();
  });

  it("creates a coded Task only after re-reading the scoped Encounter", async () => {
    const deps = dependencies();
    const app = buildApp(deps.options);
    const response = await app.inject({
      method: "POST",
      url: "/v1/follow-ups",
      headers,
      payload: {
        patientId: "patient-1",
        encounterId: "encounter-1",
        dueAt: "2026-09-13T09:00:00+08:00",
        reasonCode: "RESULT_REVIEW",
      },
    });
    expect(response.statusCode).toBe(200);
    expect(deps.clinicalGateway.getEncounter).toHaveBeenCalledWith(
      { tenantId: "ten-a", clinicId: "cli-a" },
      "encounter-1",
    );
    expect(deps.clinicalGateway.createFollowUp).toHaveBeenCalledWith(
      expect.objectContaining({
        patientId: "patient-1",
        encounterId: "encounter-1",
        reasonCode: "RESULT_REVIEW",
      }),
    );
    expect(deps.auditAppend).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "FOLLOW_UP_CREATE",
        outcome: "SUCCEEDED",
      }),
    );
    await app.close();
  });

  it("rejects an Encounter whose Patient does not match and records the failed attempt", async () => {
    const createFollowUp = vi.fn();
    const deps = dependencies({
      gateway: gateway({
        getEncounter: vi.fn().mockResolvedValue({
          id: "encounter-1",
          patientId: "patient-other",
          status: "in-progress",
          startedAt: "2026-09-12T00:00:00.000Z",
        }),
        createFollowUp,
      }),
    });
    const app = buildApp(deps.options);
    const response = await app.inject({
      method: "POST",
      url: "/v1/follow-ups",
      headers,
      payload: {
        patientId: "patient-1",
        encounterId: "encounter-1",
        dueAt: "2026-09-13T09:00:00+08:00",
        reasonCode: "ROUTINE",
      },
    });
    expect(response.statusCode).toBe(409);
    expect(response.json().error.code).toBe("FOLLOW_UP_PATIENT_MISMATCH");
    expect(createFollowUp).not.toHaveBeenCalled();
    expect(deps.auditAppend).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "FOLLOW_UP_CREATE",
        outcome: "FAILED",
        failureCode: "FOLLOW_UP_PATIENT_MISMATCH",
      }),
    );
    await app.close();
  });

  it("fails closed before the write when follow-up audit is unavailable", async () => {
    const createFollowUp = vi.fn();
    const deps = dependencies({
      gateway: gateway({ createFollowUp }),
      auditAppend: vi.fn().mockRejectedValue(new Error("audit unavailable")),
    });
    const app = buildApp(deps.options);
    const response = await app.inject({
      method: "POST",
      url: "/v1/follow-ups",
      headers,
      payload: {
        patientId: "patient-1",
        encounterId: "encounter-1",
        dueAt: "2026-09-13T09:00:00+08:00",
        reasonCode: "ROUTINE",
      },
    });
    expect(response.statusCode).toBe(503);
    expect(response.json().error.code).toBe("FOLLOW_UP_AUDIT_FAILED");
    expect(createFollowUp).not.toHaveBeenCalled();
    await app.close();
  });

  it("fails closed before reading a list when follow-up audit is unavailable", async () => {
    const listFollowUps = vi.fn();
    const deps = dependencies({
      gateway: gateway({ listFollowUps }),
      auditAppend: vi.fn().mockRejectedValue(new Error("audit unavailable")),
    });
    const app = buildApp(deps.options);
    const response = await app.inject({
      method: "GET",
      url: "/v1/follow-ups?date=2026-09-13",
      headers,
    });
    expect(response.statusCode).toBe(503);
    expect(response.json().error.code).toBe("FOLLOW_UP_AUDIT_FAILED");
    expect(listFollowUps).not.toHaveBeenCalled();
    await app.close();
  });

  it("allows clinic admin reads and coded cancellation but denies create or complete", async () => {
    const deps = dependencies({ role: "CLINIC_ADMIN" });
    const app = buildApp(deps.options);
    const read = await app.inject({
      method: "GET",
      url: "/v1/follow-ups?date=2026-09-13",
      headers,
    });
    expect(read.statusCode).toBe(200);
    const create = await app.inject({
      method: "POST",
      url: "/v1/follow-ups",
      headers,
      payload: {
        patientId: "patient-1",
        encounterId: "encounter-1",
        dueAt: "2026-09-13T09:00:00+08:00",
        reasonCode: "ROUTINE",
      },
    });
    expect(create.statusCode).toBe(403);
    expect(create.json().error.code).toBe("FOLLOW_UP_ACCESS_FORBIDDEN");
    const complete = await app.inject({
      method: "POST",
      url: "/v1/follow-ups/follow-up-1/complete",
      headers,
      payload: { expectedVersion: "1" },
    });
    expect(complete.statusCode).toBe(403);
    const cancel = await app.inject({
      method: "POST",
      url: "/v1/follow-ups/follow-up-1/cancel",
      headers,
      payload: {
        expectedVersion: "1",
        cancellationCode: "ENTERED_IN_ERROR",
      },
    });
    expect(cancel.statusCode).toBe(200);
    expect(cancel.json().data.followUp).toMatchObject({
      status: "cancelled",
      cancellationCode: "ENTERED_IN_ERROR",
    });
    await app.close();
  });

  it("denies cross-clinic access before reading follow-ups", async () => {
    const listFollowUps = vi.fn();
    const deps = dependencies({
      gateway: gateway({ listFollowUps }),
    });
    const app = buildApp(deps.options);
    const response = await app.inject({
      method: "GET",
      url: "/v1/follow-ups?date=2026-09-13",
      headers: { ...headers, "x-clinic-id": "cli-other" },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe("FOLLOW_UP_ACCESS_FORBIDDEN");
    expect(listFollowUps).not.toHaveBeenCalled();
    await app.close();
  });

  it("denies platform administrators without a clinic staff role", async () => {
    const listFollowUps = vi.fn();
    const deps = dependencies({
      role: "PLATFORM_ADMIN",
      gateway: gateway({ listFollowUps }),
    });
    const app = buildApp(deps.options);
    const response = await app.inject({
      method: "GET",
      url: "/v1/follow-ups?date=2026-09-13",
      headers,
    });
    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe("FOLLOW_UP_ACCESS_FORBIDDEN");
    expect(listFollowUps).not.toHaveBeenCalled();
    await app.close();
  });

  it("completes a requested Task with expected FHIR version", async () => {
    const deps = dependencies();
    const app = buildApp(deps.options);
    const response = await app.inject({
      method: "POST",
      url: "/v1/follow-ups/follow-up-1/complete",
      headers,
      payload: { expectedVersion: "1" },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.followUp.status).toBe("completed");
    expect(deps.clinicalGateway.transitionFollowUp).toHaveBeenCalledWith(
      expect.objectContaining({
        followUpId: "follow-up-1",
        targetStatus: "completed",
        expectedVersion: "1",
      }),
    );
    await app.close();
  });

  it("cancels a requested Task only with a controlled reason code", async () => {
    const deps = dependencies();
    const app = buildApp(deps.options);
    const response = await app.inject({
      method: "POST",
      url: "/v1/follow-ups/follow-up-1/cancel",
      headers,
      payload: {
        expectedVersion: "1",
        cancellationCode: "DUPLICATE",
      },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.followUp).toMatchObject({
      status: "cancelled",
      cancellationCode: "DUPLICATE",
    });
    expect(deps.clinicalGateway.transitionFollowUp).toHaveBeenCalledWith(
      expect.objectContaining({
        followUpId: "follow-up-1",
        targetStatus: "cancelled",
        expectedVersion: "1",
        cancellationCode: "DUPLICATE",
      }),
    );
    await app.close();
  });
});
