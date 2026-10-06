import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../app.js";
import { AppError } from "../errors.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { EncounterNoteRepository } from "../ports/encounter-note-repository.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";
import type { WorkspaceAccessAuditRepository } from "../ports/workspace-access-audit-repository.js";

const apps: ReturnType<typeof buildApp>[] = [];
const headers = {
  "x-tenant-id": "tenant-a",
  "x-clinic-id": "clinic-a",
  "x-correlation-id": "workspace-read-7",
};

function gateway(): ClinicalGateway {
  return {
    checkReady: vi.fn().mockResolvedValue(undefined),
    searchPatientCandidates: vi.fn().mockResolvedValue([]),
    getPatientCandidate: vi.fn(),
    registerPatient: vi.fn(),
    startEncounter: vi.fn(),
    getEncounter: vi.fn(),
    getDoctorWorkspace: vi.fn().mockResolvedValue({
      patient: {
        id: "patient-7",
        displayName: "张三",
        gender: "male",
        birthDate: "1980-02-03",
        patientNumber: "MRN-7",
        identityConfirmation: "not-recorded",
      },
      currentEncounter: {
        id: "encounter-current",
        patientId: "patient-7",
        status: "in-progress",
        startedAt: "2026-08-19T01:00:00.000Z",
      },
      clinicId: "clinic-a",
      history: [
        {
          id: "encounter-newer",
          status: "finished",
          startedAt: "2026-08-18T01:00:00.000Z",
          encounterType: "ambulatory",
        },
        {
          id: "encounter-older",
          status: "finished",
          startedAt: "2026-08-10T01:00:00.000Z",
          encounterType: "ambulatory",
        },
      ],
    }),
  };
}

function noteRepository(): EncounterNoteRepository {
  return {
    findDraft: vi.fn(),
    findDraftSummaries: vi.fn().mockResolvedValue([
      {
        encounterId: "encounter-newer",
        status: "draft",
        version: 2,
        updatedAt: "2026-08-18T02:00:00.000Z",
      },
    ]),
    saveDraft: vi.fn(),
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

function auditRepository(): WorkspaceAccessAuditRepository {
  return {
    recordPatientHistoryRead: vi.fn().mockResolvedValue(undefined),
    recordAuthenticationEvent: vi.fn().mockResolvedValue(undefined),
    recordIdentityLifecycleEvent: vi.fn().mockResolvedValue(undefined),
  };
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map(async (app) => app.close()));
});

describe("doctor workspace API", () => {
  it("returns scoped visit headers in one request only after every patient read is audited", async () => {
    const clinicalGateway = gateway();
    const base = await clinicalGateway.getDoctorWorkspace(
      { tenantId: "tenant-a", clinicId: "clinic-a" },
      "encounter-current",
    );
    clinicalGateway.getDoctorWorkspace = vi.fn(async (_context, id) => {
      if (id === "outside-clinic")
        throw new AppError(404, "ENCOUNTER_NOT_FOUND", "未找到接诊记录。");
      return { ...base, currentEncounter: { ...base.currentEncounter, id } };
    });
    const workspaceAccessAuditRepository = auditRepository();
    const app = buildApp({
      clinicalGateway,
      principalResolver: doctor,
      workspaceAccessAuditRepository,
    });
    apps.push(app);
    const response = await app.inject({
      method: "POST",
      url: "/v1/doctor-workspace/visit-headers",
      headers,
      payload: {
        encounterIds: ["encounter-a", "encounter-b", "outside-clinic"],
      },
    });
    expect(response.statusCode).toBe(200);
    expect(
      response
        .json()
        .data.headers.map((item: { encounterId: string }) => item.encounterId),
    ).toEqual(["encounter-a", "encounter-b"]);
    expect(
      workspaceAccessAuditRepository.recordPatientHistoryRead,
    ).toHaveBeenCalledTimes(2);
  });

  it("fails closed on batch audit failure", async () => {
    const clinicalGateway = gateway();
    const base = await clinicalGateway.getDoctorWorkspace(
      { tenantId: "tenant-a", clinicId: "clinic-a" },
      "encounter-current",
    );
    clinicalGateway.getDoctorWorkspace = vi.fn(async (_context, id) => ({
      ...base,
      currentEncounter: { ...base.currentEncounter, id },
    }));
    const audit = auditRepository();
    audit.recordPatientHistoryRead = vi
      .fn()
      .mockRejectedValue(new Error("audit unavailable"));
    const app = buildApp({
      clinicalGateway,
      principalResolver: doctor,
      workspaceAccessAuditRepository: audit,
    });
    apps.push(app);
    const response = await app.inject({
      method: "POST",
      url: "/v1/doctor-workspace/visit-headers",
      headers,
      payload: { encounterIds: ["encounter-a"] },
    });
    expect(response.statusCode).toBe(500);
    expect(response.json().data).toBeUndefined();
  });

  it("skips ended encounters without failing active visit headers", async () => {
    const clinicalGateway = gateway();
    const base = await clinicalGateway.getDoctorWorkspace(
      { tenantId: "tenant-a", clinicId: "clinic-a" },
      "encounter-current",
    );
    clinicalGateway.getDoctorWorkspace = vi.fn(async (_context, id) => {
      if (id === "encounter-ended")
        throw new AppError(409, "ENCOUNTER_NOT_ACTIVE", "该就诊已结束。");
      return { ...base, currentEncounter: { ...base.currentEncounter, id } };
    });
    const audit = auditRepository();
    const app = buildApp({
      clinicalGateway,
      principalResolver: doctor,
      workspaceAccessAuditRepository: audit,
    });
    apps.push(app);
    const response = await app.inject({
      method: "POST",
      url: "/v1/doctor-workspace/visit-headers",
      headers,
      payload: { encounterIds: ["encounter-ended", "encounter-current"] },
    });
    expect(response.statusCode).toBe(200);
    expect(
      response
        .json()
        .data.headers.map((item: { encounterId: string }) => item.encounterId),
    ).toEqual(["encounter-current"]);
    expect(audit.recordPatientHistoryRead).toHaveBeenCalledTimes(1);
  });

  it("returns the current patient only after server-side authorization, working-layer and audit controls are configured", async () => {
    const clinicalGateway = gateway();
    const encounterNoteRepository = noteRepository();
    const workspaceAccessAuditRepository = auditRepository();
    const app = buildApp({
      clinicalGateway,
      encounterNoteRepository,
      principalResolver: doctor,
      workspaceAccessAuditRepository,
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-current/workspace",
      headers,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      data: {
        workspace: expect.objectContaining({
          patient: expect.objectContaining({
            id: "patient-7",
            patientNumber: "MRN-7",
            identityConfirmation: "not-recorded",
          }),
          currentEncounter: expect.objectContaining({
            id: "encounter-current",
          }),
          history: [
            expect.objectContaining({
              id: "encounter-newer",
              draftStatus: "draft-present",
            }),
            expect.objectContaining({
              id: "encounter-older",
              draftStatus: "no-working-draft",
            }),
          ],
        }),
      },
      correlationId: "workspace-read-7",
    });
    expect(JSON.stringify(response.json())).not.toContain("subjective");
    expect(clinicalGateway.getDoctorWorkspace).toHaveBeenCalledWith(
      { tenantId: "tenant-a", clinicId: "clinic-a" },
      "encounter-current",
    );
    expect(encounterNoteRepository.findDraftSummaries).toHaveBeenCalledWith({
      context: { tenantId: "tenant-a", clinicId: "clinic-a" },
      patientId: "patient-7",
      encounterIds: ["encounter-newer", "encounter-older"],
    });
    expect(
      workspaceAccessAuditRepository.recordPatientHistoryRead,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: "doctor-1",
        actorRole: "DOCTOR",
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        patientId: "patient-7",
        encounterId: "encounter-current",
        correlationId: "workspace-read-7",
      }),
    );
  });

  it("overlays recorded identity confirmation from a bound receipt without exposing the receipt id", async () => {
    const patientConfirmationGate = {
      issue: vi.fn(),
      bindToEncounter: vi.fn(),
      attachBoundEncounter: vi.fn(),
      findBoundEncounter: vi.fn().mockResolvedValue(true),
    };
    const app = buildApp({
      clinicalGateway: gateway(),
      encounterNoteRepository: noteRepository(),
      principalResolver: doctor,
      workspaceAccessAuditRepository: auditRepository(),
      patientConfirmationGate,
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-current/workspace",
      headers,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().data.workspace.patient.identityConfirmation).toBe(
      "recorded",
    );
    expect(patientConfirmationGate.findBoundEncounter).toHaveBeenCalledWith({
      context: { tenantId: "tenant-a", clinicId: "clinic-a" },
      patientId: "patient-7",
      encounterId: "encounter-current",
    });
    expect(JSON.stringify(response.json())).not.toContain("123e4567");
  });

  it("keeps not-recorded when confirmation lookup fails and still returns the workspace", async () => {
    const app = buildApp({
      clinicalGateway: gateway(),
      encounterNoteRepository: noteRepository(),
      principalResolver: doctor,
      workspaceAccessAuditRepository: auditRepository(),
      patientConfirmationGate: {
        issue: vi.fn(),
        bindToEncounter: vi.fn(),
        attachBoundEncounter: vi.fn(),
        findBoundEncounter: vi.fn().mockRejectedValue(new Error("lookup down")),
      },
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-current/workspace",
      headers,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().data.workspace.patient.identityConfirmation).toBe(
      "not-recorded",
    );
    expect(response.json().data.workspace.patient.displayName).toBe("张三");
  });

  it("fails closed when sensitive-history audit storage is absent", async () => {
    const app = buildApp({
      clinicalGateway: gateway(),
      encounterNoteRepository: noteRepository(),
      principalResolver: doctor,
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-current/workspace",
      headers,
    });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: { code: "DOCTOR_WORKSPACE_AUDIT_UNCONFIGURED" },
    });
  });

  it("honors an injected authorization service denial before any patient or history read", async () => {
    const clinicalGateway = gateway();
    const workspaceAccessAuditRepository = auditRepository();
    const authorizationService = {
      authorize: vi.fn().mockReturnValue({
        outcome: "DENY" as const,
        reason: "CLINICAL_QUALIFICATION_REQUIRED" as const,
      }),
    };
    const app = buildApp({
      clinicalGateway,
      encounterNoteRepository: noteRepository(),
      principalResolver: doctor,
      authorizationService,
      workspaceAccessAuditRepository,
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-current/workspace",
      headers,
    });

    expect(response.statusCode).toBe(403);
    expect(authorizationService.authorize).toHaveBeenCalledWith({
      principal: doctorPrincipal(),
      action: "DOCTOR_WORKSPACE_READ",
      resourceScope: { tenantId: "tenant-a", clinicId: "clinic-a" },
    });
    expect(clinicalGateway.getDoctorWorkspace).not.toHaveBeenCalled();
    expect(
      workspaceAccessAuditRepository.recordPatientHistoryRead,
    ).not.toHaveBeenCalled();
  });

  it("rejects a non-doctor role before any patient or history read", async () => {
    const clinicalGateway = gateway();
    const workspaceAccessAuditRepository = auditRepository();
    const app = buildApp({
      clinicalGateway,
      encounterNoteRepository: noteRepository(),
      principalResolver: {
        resolve: vi.fn().mockResolvedValue(
          doctorPrincipal({
            id: "nurse-1",
            roleAssignments: [
              {
                role: "NURSE",
                tenantId: "tenant-a",
                clinicId: "clinic-a",
                active: true,
              },
            ],
          }),
        ),
      },
      workspaceAccessAuditRepository,
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-current/workspace",
      headers,
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({
      error: { code: "CLINICAL_ACCESS_FORBIDDEN" },
    });
    expect(clinicalGateway.getDoctorWorkspace).not.toHaveBeenCalled();
    expect(
      workspaceAccessAuditRepository.recordPatientHistoryRead,
    ).not.toHaveBeenCalled();
  });

  it("rejects a doctor role without an active physician qualification before any patient or history read", async () => {
    const clinicalGateway = gateway();
    const workspaceAccessAuditRepository = auditRepository();
    const app = buildApp({
      clinicalGateway,
      encounterNoteRepository: noteRepository(),
      principalResolver: {
        resolve: vi
          .fn()
          .mockResolvedValue(doctorPrincipal({ clinicalQualifications: [] })),
      },
      workspaceAccessAuditRepository,
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-current/workspace",
      headers,
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({
      error: { code: "CLINICAL_ACCESS_FORBIDDEN" },
    });
    expect(clinicalGateway.getDoctorWorkspace).not.toHaveBeenCalled();
    expect(
      workspaceAccessAuditRepository.recordPatientHistoryRead,
    ).not.toHaveBeenCalled();
  });

  it("does not return a different patient when the scoped encounter is rejected", async () => {
    const clinicalGateway = gateway();
    const workspaceAccessAuditRepository = auditRepository();
    clinicalGateway.getDoctorWorkspace = vi
      .fn()
      .mockRejectedValue(
        new AppError(
          404,
          "ENCOUNTER_NOT_FOUND",
          "未找到当前诊所范围内的接诊记录。",
        ),
      );
    const app = buildApp({
      clinicalGateway,
      encounterNoteRepository: noteRepository(),
      principalResolver: doctor,
      workspaceAccessAuditRepository,
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-other/workspace",
      headers,
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({
      error: { code: "ENCOUNTER_NOT_FOUND" },
    });
    expect(
      workspaceAccessAuditRepository.recordPatientHistoryRead,
    ).not.toHaveBeenCalled();
  });

  it("denies browser-requested tenant or clinic scopes outside trusted active membership", async () => {
    for (const trustedScope of [
      { tenantId: "tenant-b", clinicId: "clinic-a" },
      { tenantId: "tenant-a", clinicId: "clinic-b" },
    ]) {
      const clinicalGateway = gateway();
      const app = buildApp({
        clinicalGateway,
        encounterNoteRepository: noteRepository(),
        principalResolver: {
          resolve: vi.fn().mockResolvedValue({
            id: "doctor-1",
            roleAssignments: [
              { role: "DOCTOR", ...trustedScope, active: true },
            ],
            clinicMemberships: [{ ...trustedScope, active: true }],
            clinicalQualifications: [
              { type: "PHYSICIAN", ...trustedScope, active: true },
            ],
          }),
        },
        workspaceAccessAuditRepository: auditRepository(),
      });
      apps.push(app);

      const response = await app.inject({
        method: "GET",
        url: "/v1/encounters/encounter-current/workspace",
        headers,
      });

      expect(response.statusCode).toBe(403);
      expect(response.json()).toMatchObject({
        error: { code: "CLINICAL_ACCESS_FORBIDDEN" },
      });
      expect(clinicalGateway.getDoctorWorkspace).not.toHaveBeenCalled();
    }
  });
});
