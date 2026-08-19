import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../app.js";
import type { EncounterNoteRepository } from "../ports/encounter-note-repository.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";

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
      version: 1,
      authorId: "clinician-1",
      subjective: "咳嗽两天",
      updatedAt: "2026-08-13T00:01:00.000Z",
    }),
    findDraftSummaries: vi.fn().mockResolvedValue([]),
    saveDraft: vi.fn().mockResolvedValue({
      id: "note-1",
      encounterId: "encounter-7",
      patientId: "patient-7",
      status: "draft",
      version: 1,
      authorId: "clinician-1",
      subjective: "咳嗽两天",
      updatedAt: "2026-08-13T00:01:00.000Z",
    }),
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

  it("restores a scoped clinician draft only after encounter and role checks", async () => {
    const clinicalGateway = gateway();
    const encounterNoteRepository = repository();
    const app = buildApp({
      clinicalGateway,
      encounterNoteRepository,
      principalResolver: clinician,
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-7/note-draft",
      headers,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      data: { note: { status: "draft", authorId: "clinician-1" } },
    });
    expect(clinicalGateway.getEncounter).toHaveBeenCalledWith(
      { tenantId: "tenant-a", clinicId: "clinic-a" },
      "encounter-7",
    );
    expect(encounterNoteRepository.findDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        encounterId: "encounter-7",
        patientId: "patient-7",
        actorId: "clinician-1",
        correlationId: expect.any(String),
      }),
    );
  });

  it("saves an attributed clinician draft only after scoped encounter and role checks", async () => {
    const clinicalGateway = gateway();
    const encounterNoteRepository = repository();
    const app = buildApp({
      clinicalGateway,
      encounterNoteRepository,
      principalResolver: clinician,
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
      data: { note: { status: "draft", authorId: "clinician-1" } },
    });
    expect(clinicalGateway.getEncounter).toHaveBeenCalledWith(
      { tenantId: "tenant-a", clinicId: "clinic-a" },
      "encounter-7",
    );
    expect(encounterNoteRepository.saveDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        encounterId: "encounter-7",
        patientId: "patient-7",
        authorId: "clinician-1",
        correlationId: expect.any(String),
      }),
    );
  });

  it("refuses a non-clinician even when the note repository exists", async () => {
    const app = buildApp({
      clinicalGateway: gateway(),
      encounterNoteRepository: repository(),
      principalResolver: {
        resolve: vi.fn().mockResolvedValue({
          id: "reception-1",
          roles: ["RECEPTION"],
          tenantId: "tenant-a",
          clinicIds: ["clinic-a"],
        }),
      },
    });
    apps.push(app);

    const readResponse = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-7/note-draft",
      headers,
    });

    expect(readResponse.statusCode).toBe(403);
    expect(readResponse.json()).toMatchObject({
      error: { code: "CLINICIAN_ROLE_REQUIRED" },
    });

    const response = await app.inject({
      method: "PUT",
      url: "/v1/encounters/encounter-7/note-draft",
      headers,
      payload: { subjective: "咳嗽两天" },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({
      error: { code: "CLINICIAN_ROLE_REQUIRED" },
    });
  });
});
