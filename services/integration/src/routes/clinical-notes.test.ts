import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../app.js";
import { AppError } from "../errors.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { EncounterNoteRepository } from "../ports/encounter-note-repository.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";
import type {
  ClinicalRecordAuditInput,
  ClinicalRecordAuditRepository,
} from "../ports/clinical-record-audit-repository.js";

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
    syncFormalNote: vi.fn().mockResolvedValue({
      documentReferenceId: "doc-ref-1",
      status: "current",
      docStatus: "final",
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
    confirmNote: vi.fn(),
    correctNote: vi.fn(),
    listRevisions: vi.fn(),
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
      payload: { subjective: "咳嗽两天", assessment: "急性支气管炎" },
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
            clinicalQualifications: [
              {
                type: "REGISTERED_NURSE",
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

// ===== ACI-0115: formal note confirmation/correction state machine =====

const AUDIT_OPERATION_KEY =
  "test-managed-note-audit-operation-key-0123456789ab";

function formalRepository(
  overrides: Partial<EncounterNoteRepository> = {},
): EncounterNoteRepository {
  return {
    ...repository(),
    confirmNote:
      overrides.confirmNote ??
      vi.fn().mockResolvedValue({
        revision: {
          id: "revision-0",
          noteId: "note-1",
          encounterId: "encounter-7",
          patientId: "patient-7",
          revisionNo: 0,
          subjective: "咳嗽两天",
          contentHash: "a".repeat(64),
          confirmedBy: "doctor-1",
          createdAt: "2026-08-26T02:00:00.000Z",
        },
        note: {
          id: "note-1",
          encounterId: "encounter-7",
          patientId: "patient-7",
          status: "draft" as const,
          reviewState: "not_submitted" as const,
          formalState: "confirmed" as const,
          confirmation: { currentRevisionNo: 0 },
          version: 1,
          authorId: "doctor-1",
          provenance: {
            sourceType: "manual" as const,
            authorId: "doctor-1",
            contentHash: "a".repeat(64),
            updatedAt: "2026-08-26T02:00:00.000Z",
          },
          subjective: "咳嗽两天",
          updatedAt: "2026-08-26T02:00:00.000Z",
        },
        replayed: false,
      }),
    correctNote:
      overrides.correctNote ??
      vi.fn().mockResolvedValue({
        revision: {
          id: "revision-1",
          noteId: "note-1",
          encounterId: "encounter-7",
          patientId: "patient-7",
          revisionNo: 1,
          predecessorRevisionId: "revision-0",
          subjective: "咳嗽两天加重",
          contentHash: "b".repeat(64),
          reasonCode: "CLINICAL_CORRECTION" as const,
          reasonDetail: "补充病情进展",
          confirmedBy: "doctor-1",
          createdAt: "2026-08-26T03:00:00.000Z",
        },
        note: {
          id: "note-1",
          encounterId: "encounter-7",
          patientId: "patient-7",
          status: "draft" as const,
          reviewState: "not_submitted" as const,
          formalState: "confirmed" as const,
          confirmation: { currentRevisionNo: 1 },
          version: 2,
          authorId: "doctor-1",
          provenance: {
            sourceType: "manual" as const,
            authorId: "doctor-1",
            contentHash: "b".repeat(64),
            updatedAt: "2026-08-26T03:00:00.000Z",
          },
          subjective: "咳嗽两天加重",
          updatedAt: "2026-08-26T03:00:00.000Z",
        },
        replayed: false,
      }),
    listRevisions:
      overrides.listRevisions ??
      vi.fn().mockResolvedValue([
        {
          id: "revision-0",
          noteId: "note-1",
          encounterId: "encounter-7",
          patientId: "patient-7",
          revisionNo: 0,
          contentHash: "a".repeat(64),
          confirmedBy: "doctor-1",
          createdAt: "2026-08-26T02:00:00.000Z",
        },
        {
          id: "revision-1",
          noteId: "note-1",
          encounterId: "encounter-7",
          patientId: "patient-7",
          revisionNo: 1,
          predecessorRevisionId: "revision-0",
          subjective: "咳嗽两天加重",
          contentHash: "b".repeat(64),
          reasonCode: "CLINICAL_CORRECTION" as const,
          reasonDetail: "补充病情进展",
          confirmedBy: "doctor-1",
          createdAt: "2026-08-26T03:00:00.000Z",
        },
      ]),
    ...overrides,
  };
}

function auditRepository(): ClinicalRecordAuditRepository & {
  append: ReturnType<typeof vi.fn>;
} {
  return { append: vi.fn().mockResolvedValue(undefined) };
}

function formalApp(
  encounterNoteRepository: EncounterNoteRepository,
  audit?: ClinicalRecordAuditRepository,
  resolver: PrincipalResolver = doctor,
  clinicalGateway: ClinicalGateway = gateway(),
) {
  const app = buildApp({
    clinicalGateway,
    encounterNoteRepository,
    ...(audit ? { clinicalRecordAuditRepository: audit } : {}),
    ...(audit ? { clinicalAuditOperationKey: AUDIT_OPERATION_KEY } : {}),
    principalResolver: resolver,
  });
  apps.push(app);
  return { app, clinicalGateway };
}

const nurse: PrincipalResolver = {
  resolve: vi.fn().mockResolvedValue({
    id: "nurse-1",
    roleAssignments: [
      {
        role: "NURSE",
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        active: true,
      },
    ],
    clinicMemberships: [
      { tenantId: "tenant-a", clinicId: "clinic-a", active: true },
    ],
    clinicalQualifications: [],
  }),
};

describe("clinical note confirmation/correction API (ACI-0115)", () => {
  it("fails before the local commit when formal-note synchronization is unavailable", async () => {
    const encounterNoteRepository = formalRepository();
    const clinicalGateway = gateway();
    delete clinicalGateway.syncFormalNote;
    const { app } = formalApp(
      encounterNoteRepository,
      auditRepository(),
      doctor,
      clinicalGateway,
    );

    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/note-confirm",
      headers,
      payload: {},
    });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: { code: "CLINICAL_FORMAL_NOTE_SYNC_UNCONFIGURED" },
    });
    expect(encounterNoteRepository.confirmNote).not.toHaveBeenCalled();
  });

  it("confirms a draft via the explicit doctor-only action with full audit trail", async () => {
    const encounterNoteRepository = formalRepository();
    const audit = auditRepository();
    const { app } = formalApp(encounterNoteRepository, audit);

    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/note-confirm",
      headers,
      payload: {},
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().data.note.formalState).toBe("confirmed");
    expect(response.json().data.revision.revisionNo).toBe(0);
    expect(encounterNoteRepository.confirmNote).toHaveBeenCalledTimes(1);

    const events = audit.append.mock.calls.map(
      (call) => call[0] as ClinicalRecordAuditInput,
    );
    expect(events.map((event) => event.outcome)).toEqual([
      "ATTEMPTED",
      "SUCCEEDED",
    ]);
    expect(events[0].action).toBe("NOTE_CONFIRM");
    expect(events[0].actorRole).toBe("DOCTOR");
    expect(events[0].operationId).toBe(events[1].operationId);
    expect(events[1].resourceId).toBe("revision-0");
  });

  it("fails closed with 503 when the clinical audit store is unconfigured", async () => {
    const encounterNoteRepository = formalRepository();
    const { app } = formalApp(encounterNoteRepository);

    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/note-confirm",
      headers,
      payload: {},
    });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: { code: "CLINICAL_AUDIT_UNCONFIGURED" },
    });
    expect(encounterNoteRepository.confirmNote).not.toHaveBeenCalled();
  });

  it("denies nurse confirmation with 403 CLINICAL_INSUFFICIENT_QUALIFICATION before any encounter read or state change", async () => {
    const encounterNoteRepository = formalRepository();
    const { app, clinicalGateway } = formalApp(
      encounterNoteRepository,
      auditRepository(),
      nurse,
    );

    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/note-confirm",
      headers,
      payload: {},
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({
      error: { code: "CLINICAL_INSUFFICIENT_QUALIFICATION" },
    });
    expect(clinicalGateway.getEncounter).not.toHaveBeenCalled();
    expect(encounterNoteRepository.confirmNote).not.toHaveBeenCalled();
  });

  it("denies nurse correction with 403 CLINICAL_INSUFFICIENT_QUALIFICATION before any encounter read or state change", async () => {
    const encounterNoteRepository = formalRepository();
    const { app, clinicalGateway } = formalApp(
      encounterNoteRepository,
      auditRepository(),
      nurse,
    );

    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/note-corrections",
      headers,
      payload: {
        subjective: "试图以护士身份修改",
        reasonCode: "CLINICAL_CORRECTION",
        reasonDetail: "测试",
        expectedRevisionNo: 0,
      },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({
      error: { code: "CLINICAL_INSUFFICIENT_QUALIFICATION" },
    });
    expect(clinicalGateway.getEncounter).not.toHaveBeenCalled();
    expect(encounterNoteRepository.correctNote).not.toHaveBeenCalled();
  });

  it("appends a correction revision with structured reason and records it in audit", async () => {
    const encounterNoteRepository = formalRepository();
    const audit = auditRepository();
    const { app } = formalApp(encounterNoteRepository, audit);

    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/note-corrections",
      headers: { ...headers, "idempotency-key": "correction-request-1" },
      payload: {
        subjective: "咳嗽两天加重",
        reasonCode: "CLINICAL_CORRECTION",
        reasonDetail: "补充病情进展",
        expectedRevisionNo: 0,
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().data.revision.revisionNo).toBe(1);
    expect(response.json().data.revision.predecessorRevisionId).toBe(
      "revision-0",
    );
    expect(encounterNoteRepository.correctNote).toHaveBeenCalledWith(
      expect.objectContaining({
        correction: expect.objectContaining({
          reasonCode: "CLINICAL_CORRECTION",
          expectedRevisionNo: 0,
        }),
      }),
    );

    const outcomes = audit.append.mock.calls.map(
      (call) => call[0] as ClinicalRecordAuditInput,
    );
    expect(outcomes.map((event) => event.outcome)).toEqual([
      "ATTEMPTED",
      "SUCCEEDED",
    ]);
    expect(outcomes[1].action).toBe("NOTE_CORRECTION");
  });

  it("rejects corrections without a structured reason code before any write", async () => {
    const encounterNoteRepository = formalRepository();
    const { app, clinicalGateway } = formalApp(
      encounterNoteRepository,
      auditRepository(),
    );

    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/note-corrections",
      headers,
      payload: {
        subjective: "咳嗽两天加重",
        expectedRevisionNo: 0,
      },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      error: { code: "VALIDATION_ERROR" },
    });
    expect(clinicalGateway.getEncounter).not.toHaveBeenCalled();
    expect(encounterNoteRepository.correctNote).not.toHaveBeenCalled();
  });

  it("records FAILED terminal audit for deterministic rejections such as double confirmation", async () => {
    const encounterNoteRepository = formalRepository({
      confirmNote: vi
        .fn()
        .mockRejectedValue(
          new AppError(
            409,
            "NOTE_ALREADY_CONFIRMED",
            "病历已处于确认状态",
            false,
          ),
        ),
    });
    const audit = auditRepository();
    const { app } = formalApp(encounterNoteRepository, audit);

    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/note-confirm",
      headers,
      payload: {},
    });

    expect(response.statusCode).toBe(409);
    const events = audit.append.mock.calls.map(
      (call) => call[0] as ClinicalRecordAuditInput,
    );
    expect(events.map((event) => event.outcome)).toEqual([
      "ATTEMPTED",
      "FAILED",
    ]);
    expect(events[1].failureCode).toBe("NOTE_ALREADY_CONFIRMED");
  });

  it("rejects PUT /note-draft with 409 NOTE_ALREADY_CONFIRMED when note is already confirmed or voided", async () => {
    const encounterNoteRepository = formalRepository({
      saveDraft: vi
        .fn()
        .mockRejectedValue(
          new AppError(
            409,
            "NOTE_ALREADY_CONFIRMED",
            "病历已处于正式确认或作废状态，禁止通过草稿保存路径修改。",
            false,
          ),
        ),
    });
    const { app } = formalApp(encounterNoteRepository);

    const response = await app.inject({
      method: "PUT",
      url: "/v1/encounters/encounter-7/note-draft",
      headers,
      payload: { subjective: "改写已确认病历" },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      error: { code: "NOTE_ALREADY_CONFIRMED" },
    });
  });

  it("rejects correction with 409 NOTE_VERSION_CONFLICT on optimistic concurrency mismatch", async () => {
    const encounterNoteRepository = formalRepository({
      correctNote: vi
        .fn()
        .mockRejectedValue(
          new AppError(
            409,
            "NOTE_VERSION_CONFLICT",
            "病历已被他人补正，请刷新修订链后重试。",
            false,
          ),
        ),
    });
    const audit = auditRepository();
    const { app } = formalApp(encounterNoteRepository, audit);

    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/note-corrections",
      headers,
      payload: {
        subjective: "并发冲突补正",
        reasonCode: "CLINICAL_CORRECTION",
        reasonDetail: "测试并发冲突",
        expectedRevisionNo: 0,
      },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      error: { code: "NOTE_VERSION_CONFLICT" },
    });
  });

  it("syncs ENTERED_IN_ERROR to clinical gateway upon voiding correction", async () => {
    const encounterNoteRepository = formalRepository({
      correctNote: vi.fn().mockResolvedValue({
        revision: {
          id: "revision-void-1",
          noteId: "note-1",
          encounterId: "encounter-7",
          patientId: "patient-7",
          revisionNo: 1,
          predecessorRevisionId: "revision-0",
          reasonCode: "ENTERED_IN_ERROR" as const,
          reasonDetail: "误录作废",
          confirmedBy: "doctor-1",
          createdAt: "2026-08-26T04:00:00.000Z",
        },
        note: {
          id: "note-1",
          encounterId: "encounter-7",
          patientId: "patient-7",
          status: "draft" as const,
          reviewState: "not_submitted" as const,
          formalState: "entered_in_error" as const,
          confirmation: { currentRevisionNo: 1 },
          version: 2,
          authorId: "doctor-1",
          provenance: {
            sourceType: "manual" as const,
            authorId: "doctor-1",
            contentHash: "a".repeat(64),
            updatedAt: "2026-08-26T04:00:00.000Z",
          },
          updatedAt: "2026-08-26T04:00:00.000Z",
        },
        replayed: false,
      }),
    });
    const audit = auditRepository();
    const { app, clinicalGateway } = formalApp(encounterNoteRepository, audit);

    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/note-corrections",
      headers,
      payload: {
        reasonCode: "ENTERED_IN_ERROR",
        reasonDetail: "误录作废整单",
        expectedRevisionNo: 0,
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().data.note.formalState).toBe("entered_in_error");
    expect(clinicalGateway.syncFormalNote).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "ENTERED_IN_ERROR",
        revisionNo: 1,
        encounterId: "encounter-7",
        patientId: "patient-7",
        reasonCode: "ENTERED_IN_ERROR",
      }),
    );
  });

  it("retries formal-note sync when a correction replays the local commit", async () => {
    const encounterNoteRepository = formalRepository();
    const correctNote = vi.mocked(encounterNoteRepository.correctNote);
    const committedResult = await correctNote({} as never);
    correctNote.mockReset().mockResolvedValue({
      ...committedResult,
      replayed: true,
    });
    const { app, clinicalGateway } = formalApp(
      encounterNoteRepository,
      auditRepository(),
    );

    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/note-corrections",
      headers,
      payload: {
        reasonCode: "CLINICAL_CORRECTION",
        reasonDetail: "补充病情进展",
        expectedRevisionNo: 0,
        subjective: "咳嗽两天加重",
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().data.replayed).toBe(true);
    expect(clinicalGateway.syncFormalNote).toHaveBeenCalledTimes(1);
  });

  it("rejects confirmNote on voided note with 409 NOTE_ALREADY_VOIDED", async () => {
    const encounterNoteRepository = formalRepository({
      confirmNote: vi
        .fn()
        .mockRejectedValue(
          new AppError(
            409,
            "NOTE_ALREADY_VOIDED",
            "病历已被标记为误录作废（ENTERED_IN_ERROR），严禁确认。",
            false,
          ),
        ),
    });
    const audit = auditRepository();
    const { app } = formalApp(encounterNoteRepository, audit);

    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/note-confirm",
      headers,
      payload: {},
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      error: { code: "NOTE_ALREADY_VOIDED" },
    });
  });

  it("rejects correctNote on voided note with 409 NOTE_ALREADY_VOIDED", async () => {
    const encounterNoteRepository = formalRepository({
      correctNote: vi
        .fn()
        .mockRejectedValue(
          new AppError(
            409,
            "NOTE_ALREADY_VOIDED",
            "病历已被标记为误录作废（ENTERED_IN_ERROR），严禁再次修改或补正。",
            false,
          ),
        ),
    });
    const audit = auditRepository();
    const { app } = formalApp(encounterNoteRepository, audit);

    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/note-corrections",
      headers,
      payload: {
        subjective: "试图二次修改",
        reasonCode: "CLINICAL_CORRECTION",
        reasonDetail: "测试",
        expectedRevisionNo: 1,
      },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      error: { code: "NOTE_ALREADY_VOIDED" },
    });
  });

  it("exposes the immutable revision chain for display semantics (R6)", async () => {
    const encounterNoteRepository = formalRepository();
    const { app } = formalApp(encounterNoteRepository, auditRepository());

    const response = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-7/note-revisions",
      headers,
    });

    expect(response.statusCode).toBe(200);
    const revisions = response.json().data.revisions;
    expect(revisions.map((r: { revisionNo: number }) => r.revisionNo)).toEqual([
      0, 1,
    ]);
    expect(revisions[0].reasonCode).toBeUndefined();
    expect(revisions[1].predecessorRevisionId).toBe("revision-0");
  });

  it("retries formal-note sync after the local confirm committed but the first sync failed", async () => {
    const committedResult = {
      revision: {
        id: "revision-0",
        noteId: "note-1",
        encounterId: "encounter-7",
        patientId: "patient-7",
        revisionNo: 0,
        subjective: "咳嗽两天",
        contentHash: "a".repeat(64),
        confirmedBy: "doctor-1",
        createdAt: "2026-08-26T02:00:00.000Z",
      },
      note: {
        id: "note-1",
        encounterId: "encounter-7",
        patientId: "patient-7",
        status: "draft" as const,
        reviewState: "not_submitted" as const,
        formalState: "confirmed" as const,
        confirmation: { currentRevisionNo: 0 },
        version: 1,
        authorId: "doctor-1",
        provenance: {
          sourceType: "manual" as const,
          authorId: "doctor-1",
          contentHash: "a".repeat(64),
          updatedAt: "2026-08-26T02:00:00.000Z",
        },
        subjective: "咳嗽两天",
        updatedAt: "2026-08-26T02:00:00.000Z",
      },
    };
    const encounterNoteRepository = formalRepository({
      confirmNote: vi
        .fn()
        .mockResolvedValueOnce({ ...committedResult, replayed: false })
        .mockResolvedValueOnce({ ...committedResult, replayed: true }),
    });
    const audit = auditRepository();
    const { app, clinicalGateway } = formalApp(encounterNoteRepository, audit);
    vi.mocked(clinicalGateway.syncFormalNote!)
      .mockRejectedValueOnce(
        new AppError(
          503,
          "CLINICAL_PLATFORM_UNAVAILABLE",
          "临床数据平台暂时不可用。",
          true,
        ),
      )
      .mockResolvedValueOnce({
        documentReferenceId: "doc-ref-1",
        status: "current",
        docStatus: "final",
      });

    const firstResponse = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/note-confirm",
      headers,
      payload: {},
    });
    const retryResponse = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/note-confirm",
      headers,
      payload: {},
    });

    expect(firstResponse.statusCode).toBe(503);
    expect(firstResponse.json()).toMatchObject({
      error: { code: "CLINICAL_WRITE_OUTCOME_UNKNOWN" },
    });
    expect(retryResponse.statusCode).toBe(200);
    expect(retryResponse.json().data.replayed).toBe(true);
    expect(clinicalGateway.syncFormalNote).toHaveBeenCalledTimes(2);
  });

  it("fails closed with 503 CLINICAL_AUDIT_WRITE_FAILED when audit write throws", async () => {
    const encounterNoteRepository = formalRepository();
    const audit: ClinicalRecordAuditRepository = {
      append: vi.fn().mockRejectedValue(new Error("disk full")),
    };
    const { app } = formalApp(encounterNoteRepository, audit);

    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/note-confirm",
      headers,
      payload: {},
    });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: { code: "CLINICAL_AUDIT_WRITE_FAILED" },
    });
    expect(encounterNoteRepository.confirmNote).not.toHaveBeenCalled();
  });

  it.each([
    ["/v1/encounters/encounter-7/note-confirm", {}, "confirmNote"],
    [
      "/v1/encounters/encounter-7/note-corrections",
      {
        subjective: "更正主诉",
        reasonCode: "CLINICAL_CORRECTION",
        reasonDetail: "核对后更正",
        expectedRevisionNo: 0,
      },
      "correctNote",
    ],
  ] as const)(
    "treats a downstream 404 after a local write as unknown for %s",
    async (url, payload, localWrite) => {
      const encounterNoteRepository = formalRepository();
      const audit = auditRepository();
      const { app, clinicalGateway } = formalApp(
        encounterNoteRepository,
        audit,
      );
      vi.mocked(clinicalGateway.syncFormalNote!).mockRejectedValueOnce(
        new AppError(
          404,
          "FHIR_DOCUMENT_NOT_FOUND",
          "FHIR target missing",
          false,
        ),
      );

      const response = await app.inject({
        method: "POST",
        url,
        headers,
        payload,
      });

      expect(response.statusCode).toBe(503);
      expect(response.json()).toMatchObject({
        error: { code: "CLINICAL_WRITE_OUTCOME_UNKNOWN" },
      });
      expect(encounterNoteRepository[localWrite]).toHaveBeenCalledTimes(1);
      expect(audit.append).toHaveBeenLastCalledWith(
        expect.objectContaining({ outcome: "OUTCOME_UNKNOWN" }),
      );
    },
  );

  it("keeps the original outcome unknown when confirmation terminal audit fails after the write", async () => {
    const encounterNoteRepository = formalRepository();
    const audit = auditRepository();
    audit.append
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("terminal audit unavailable"));
    const { app, clinicalGateway } = formalApp(encounterNoteRepository, audit);

    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/note-confirm",
      headers,
      payload: {},
    });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: { code: "CLINICAL_WRITE_OUTCOME_UNKNOWN" },
    });
    expect(encounterNoteRepository.confirmNote).toHaveBeenCalledTimes(1);
    expect(clinicalGateway.syncFormalNote).toHaveBeenCalledTimes(1);
    expect(audit.append).toHaveBeenCalledTimes(2);
  });

  it("keeps the original outcome unknown when correction terminal audit fails after the write", async () => {
    const encounterNoteRepository = formalRepository();
    const audit = auditRepository();
    audit.append
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("terminal audit unavailable"));
    const { app, clinicalGateway } = formalApp(encounterNoteRepository, audit);

    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/note-corrections",
      headers: { ...headers, "idempotency-key": "correction-terminal-audit" },
      payload: {
        subjective: "更正主诉",
        reasonCode: "CLINICAL_CORRECTION",
        reasonDetail: "核对后更正",
        expectedRevisionNo: 0,
      },
    });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: { code: "CLINICAL_WRITE_OUTCOME_UNKNOWN" },
    });
    expect(encounterNoteRepository.correctNote).toHaveBeenCalledTimes(1);
    expect(clinicalGateway.syncFormalNote).toHaveBeenCalledTimes(1);
    expect(audit.append).toHaveBeenCalledTimes(2);
  });

  it("allows only the original qualified doctor to read the confirmation outcome and audits that read", async () => {
    const audit = auditRepository();
    audit.findNoteOperationOutcome = vi.fn().mockResolvedValue({
      status: "OUTCOME_UNKNOWN",
    });
    const { app } = formalApp(formalRepository(), audit);
    const response = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-7/note-confirm-operations/note-confirm-1",
      headers,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      data: { status: "OUTCOME_UNKNOWN", operationId: expect.any(String) },
    });
    expect(audit.findNoteOperationOutcome).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        actorId: "doctor-1",
        patientId: "patient-7",
        encounterId: "encounter-7",
        action: "NOTE_CONFIRM",
      }),
    );
    expect(audit.append).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "NOTE_OPERATION_READ",
        outcome: "SUCCEEDED",
      }),
    );

    const nurseApp = formalApp(formalRepository(), audit, nurse).app;
    const denied = await nurseApp.inject({
      method: "GET",
      url: "/v1/encounters/encounter-7/note-confirm-operations/note-confirm-1",
      headers,
    });
    expect(denied.statusCode).toBe(403);
    expect(audit.findNoteOperationOutcome).toHaveBeenCalledTimes(1);
  });

  it("keeps an unrecorded operation unresolved and audits the failed read", async () => {
    const audit = auditRepository();
    audit.findNoteOperationOutcome = vi.fn().mockResolvedValue({
      status: "NOT_FOUND",
    });
    const { app } = formalApp(formalRepository(), audit);

    const response = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-7/note-confirm-operations/note-confirm-absent",
      headers,
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({
      error: { code: "CLINICAL_NOTE_OPERATION_NOT_FOUND" },
    });
    expect(audit.append).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "NOTE_OPERATION_READ",
        outcome: "FAILED",
        failureCode: "CLINICAL_NOTE_OPERATION_NOT_FOUND",
      }),
    );
  });

  it("does not return a successful operation when its read audit fails", async () => {
    const audit = auditRepository();
    audit.findNoteOperationOutcome = vi.fn().mockResolvedValue({
      status: "SUCCEEDED",
      resourceId: "revision-0",
    });
    audit.append.mockRejectedValue(new Error("audit unavailable"));
    const { app } = formalApp(formalRepository(), audit);

    const response = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-7/note-confirm-operations/note-confirm-1",
      headers,
    });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: { code: "CLINICAL_AUDIT_WRITE_FAILED" },
    });
  });
});
