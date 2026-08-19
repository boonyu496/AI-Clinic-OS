import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../app.js";
import { AppError } from "../errors.js";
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

const clinician: PrincipalResolver = {
  resolve: vi.fn().mockResolvedValue({
    id: "clinician-1",
    roles: ["CLINICIAN"],
    tenantId: "tenant-a",
    clinicIds: ["clinic-a"],
  }),
};

function auditRepository(): WorkspaceAccessAuditRepository {
  return { recordPatientHistoryRead: vi.fn().mockResolvedValue(undefined) };
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map(async (app) => app.close()));
});

describe("doctor workspace API", () => {
  it("returns the current patient only after server-side scope, clinician, working-layer and audit controls are configured", async () => {
    const clinicalGateway = gateway();
    const encounterNoteRepository = noteRepository();
    const workspaceAccessAuditRepository = auditRepository();
    const app = buildApp({
      clinicalGateway,
      encounterNoteRepository,
      principalResolver: clinician,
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
        actorId: "clinician-1",
        actorRole: "CLINICIAN",
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        patientId: "patient-7",
        encounterId: "encounter-current",
        correlationId: "workspace-read-7",
      }),
    );
  });

  it("fails closed when sensitive-history audit storage is absent", async () => {
    const app = buildApp({
      clinicalGateway: gateway(),
      encounterNoteRepository: noteRepository(),
      principalResolver: clinician,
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

  it("rejects a non-clinician before any patient or history read", async () => {
    const clinicalGateway = gateway();
    const workspaceAccessAuditRepository = auditRepository();
    const app = buildApp({
      clinicalGateway,
      encounterNoteRepository: noteRepository(),
      principalResolver: {
        resolve: vi.fn().mockResolvedValue({
          id: "reception-1",
          roles: ["RECEPTION"],
          tenantId: "tenant-a",
          clinicIds: ["clinic-a"],
        }),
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
      error: { code: "CLINICIAN_ROLE_REQUIRED" },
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
      principalResolver: clinician,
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

  it("denies browser-requested tenant or clinic scopes outside the trusted clinician membership", async () => {
    for (const principalScope of [
      { tenantId: "tenant-b", clinicIds: ["clinic-a"] },
      { tenantId: "tenant-a", clinicIds: ["clinic-b"] },
    ]) {
      const clinicalGateway = gateway();
      const app = buildApp({
        clinicalGateway,
        encounterNoteRepository: noteRepository(),
        principalResolver: {
          resolve: vi.fn().mockResolvedValue({
            id: "clinician-1",
            roles: ["CLINICIAN"],
            ...principalScope,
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
        error: { code: "CLINICAL_SCOPE_FORBIDDEN" },
      });
      expect(clinicalGateway.getDoctorWorkspace).not.toHaveBeenCalled();
    }
  });
});
