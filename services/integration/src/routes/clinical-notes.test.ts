import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../app.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { EncounterNoteRepository } from "../ports/encounter-note-repository.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

const apps: ReturnType<typeof buildApp>[] = [];
const headers = {
  "x-tenant-id": "tenant-a",
  "x-clinic-id": "clinic-a",
  "idempotency-key": "note-draft-request-1",
};

afterEach(async () => {
  await Promise.all(apps.splice(0).map(async (app) => app.close()));
});

function gateway(): ClinicalGateway {
  return {
    checkReady: vi.fn().mockResolvedValue(undefined),
    searchPatientCandidates: vi.fn().mockResolvedValue([]),
    getPatientCandidate: vi.fn(),
    registerPatient: vi.fn(),
    startEncounter: vi.fn(),
    getEncounter: vi.fn().mockResolvedValue({
      id: "encounter-7",
      patientId: "patient-7",
      status: "in-progress",
      startedAt: "2026-08-13T00:00:00.000Z",
    }),
    getDoctorWorkspace: vi.fn().mockResolvedValue({
      patient: {
        id: "patient-7",
        displayName: "张三",
        identityConfirmation: "not-recorded",
      },
      currentEncounter: {
        id: "encounter-7",
        patientId: "patient-7",
        status: "in-progress",
        startedAt: "2026-08-13T00:00:00.000Z",
      },
      clinicId: "clinic-a",
      history: [],
    }),
  };
}

function repository(): EncounterNoteRepository {
  return {
    findDraft: vi.fn().mockResolvedValue({
      id: "note-1",
      encounterId: "encounter-7",
      patientId: "patient-7",
      status: "draft",
      reviewState: "not_submitted",
      formalState: "blocked",
      version: 1,
      authorId: "doctor-1",
      provenance: {
        sourceType: "manual",
        authorId: "doctor-1",
        contentHash: "a".repeat(64),
        updatedAt: "2026-08-13T00:01:00.000Z",
      },
      subjective: "咳嗽两天",
      updatedAt: "2026-08-13T00:01:00.000Z",
    }),
    findDraftSummaries: vi.fn().mockResolvedValue([]),
    saveDraft: vi.fn().mockResolvedValue({
      id: "note-1",
      encounterId: "encounter-7",
      patientId: "patient-7",
      status: "draft",
      reviewState: "not_submitted",
      formalState: "blocked",
      version: 1,
      authorId: "doctor-1",
      provenance: {
        sourceType: "manual",
        authorId: "doctor-1",
        contentHash: "a".repeat(64),
        updatedAt: "2026-08-13T00:01:00.000Z",
      },
      subjective: "咳嗽两天",
      updatedAt: "2026-08-13T00:01:00.000Z",
    }),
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

describe("clinical note draft API", () => {
  it("keeps note reads and writes closed unless repository and identity controls are configured", async () => {
    const app = buildApp({ clinicalGateway: gateway() });
    apps.push(app);

    const readResponse = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-7/note-draft",
      headers,
    });

    expect(readResponse.statusCode).toBe(503);
    expect(readResponse.json()).toMatchObject({
      error: { code: "CLINICAL_NOTE_WORKFLOW_UNCONFIGURED" },
    });

    const response = await app.inject({
      method: "PUT",
      url: "/v1/encounters/encounter-7/note-draft",
      headers,
      payload: { subjective: "咳嗽两天" },
    });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: { code: "CLINICAL_NOTE_WORKFLOW_UNCONFIGURED" },
    });
  });

  it("restores a scoped qualified doctor draft only after server-side authorization", async () => {
    const clinicalGateway = gateway();
    const encounterNoteRepository = repository();
    const app = buildApp({
      clinicalGateway,
      encounterNoteRepository,
      principalResolver: doctor,
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-7/note-draft",
      headers,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      data: {
        note: {
          status: "draft",
          reviewState: "not_submitted",
          formalState: "blocked",
          authorId: "doctor-1",
          provenance: {
            sourceType: "manual",
            authorId: "doctor-1",
          },
        },
      },
    });
    expect(clinicalGateway.getEncounter).toHaveBeenCalledWith(
      { tenantId: "tenant-a", clinicId: "clinic-a" },
      "encounter-7",
    );
    expect(encounterNoteRepository.findDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        encounterId: "encounter-7",
        patientId: "patient-7",
        actorId: "doctor-1",
        correlationId: expect.any(String),
      }),
    );
  });

  it("saves an attributed qualified doctor draft only after server-side authorization", async () => {
    const clinicalGateway = gateway();
    const encounterNoteRepository = repository();
    const app = buildApp({
      clinicalGateway,
      encounterNoteRepository,
      principalResolver: doctor,
    });
    apps.push(app);

    const response = await app.inject({
      method: "PUT",
      url: "/v1/encounters/encounter-7/note-draft",
      headers,
      payload: { subjective: "咳嗽两天", assessment: "上呼吸道症状待评估" },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      data: {
        note: {
          status: "draft",
          reviewState: "not_submitted",
          formalState: "blocked",
          authorId: "doctor-1",
          provenance: {
            sourceType: "manual",
            authorId: "doctor-1",
          },
        },
      },
    });
    expect(clinicalGateway.getEncounter).toHaveBeenCalledWith(
      { tenantId: "tenant-a", clinicId: "clinic-a" },
      "encounter-7",
    );
    expect(encounterNoteRepository.saveDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        encounterId: "encounter-7",
        patientId: "patient-7",
        authorId: "doctor-1",
        correlationId: expect.any(String),
      }),
    );
  });

  it("refuses a non-doctor role before any encounter or working-layer read", async () => {
    const clinicalGateway = gateway();
    const encounterNoteRepository = repository();
    const app = buildApp({
      clinicalGateway,
      encounterNoteRepository,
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
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-7/note-draft",
      headers,
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({
      error: { code: "CLINICAL_ACCESS_FORBIDDEN" },
    });
    expect(clinicalGateway.getEncounter).not.toHaveBeenCalled();
    expect(encounterNoteRepository.findDraft).not.toHaveBeenCalled();
  });

  it("refuses a doctor role without an active physician qualification before any note write", async () => {
    const clinicalGateway = gateway();
    const encounterNoteRepository = repository();
    const app = buildApp({
      clinicalGateway,
      encounterNoteRepository,
      principalResolver: {
        resolve: vi
          .fn()
          .mockResolvedValue(doctorPrincipal({ clinicalQualifications: [] })),
      },
    });
    apps.push(app);

    const response = await app.inject({
      method: "PUT",
      url: "/v1/encounters/encounter-7/note-draft",
      headers,
      payload: { subjective: "咳嗽两天" },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({
      error: { code: "CLINICAL_ACCESS_FORBIDDEN" },
    });
    expect(clinicalGateway.getEncounter).not.toHaveBeenCalled();
    expect(encounterNoteRepository.saveDraft).not.toHaveBeenCalled();
  });

  it("rejects client attempts to inject final or review state into a draft", async () => {
    const clinicalGateway = gateway();
    const encounterNoteRepository = repository();
    const app = buildApp({
      clinicalGateway,
      encounterNoteRepository,
      principalResolver: doctor,
    });
    apps.push(app);

    const response = await app.inject({
      method: "PUT",
      url: "/v1/encounters/encounter-7/note-draft",
      headers,
      payload: {
        subjective: "咳嗽两天",
        status: "final",
        reviewState: "submitted",
      },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      error: { code: "VALIDATION_ERROR" },
    });
    expect(encounterNoteRepository.saveDraft).not.toHaveBeenCalled();
  });

  it("denies browser-requested tenant or clinic scopes outside trusted active membership", async () => {
    for (const trustedScope of [
      { tenantId: "tenant-b", clinicId: "clinic-a" },
      { tenantId: "tenant-a", clinicId: "clinic-b" },
    ]) {
      const clinicalGateway = gateway();
      const encounterNoteRepository = repository();
      const app = buildApp({
        clinicalGateway,
        encounterNoteRepository,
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
      });
      apps.push(app);

      const response = await app.inject({
        method: "GET",
        url: "/v1/encounters/encounter-7/note-draft",
        headers,
      });

      expect(response.statusCode).toBe(403);
      expect(response.json()).toMatchObject({
        error: { code: "CLINICAL_ACCESS_FORBIDDEN" },
      });
      expect(clinicalGateway.getEncounter).not.toHaveBeenCalled();
      expect(encounterNoteRepository.findDraft).not.toHaveBeenCalled();
    }
  });
});
