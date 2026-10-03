import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../app.js";
import { AppError } from "../errors.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import type {
  EncounterNoteDraft,
  EncounterNoteRevision,
} from "../domain/clinical-note.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type {
  ClinicalRecordAuditInput,
  ClinicalRecordAuditRepository,
} from "../ports/clinical-record-audit-repository.js";
import type {
  ConfirmEncounterNoteInput,
  CorrectEncounterNoteInput,
  EncounterNoteRepository,
} from "../ports/encounter-note-repository.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

const apps: ReturnType<typeof buildApp>[] = [];
const operationKey = "independent-vr028603-audit-operation-key";

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

function createPrincipalResolver(role: "DOCTOR" | "NURSE", hasPhysician = true, doctorId = "doctor-1"): PrincipalResolver {
  const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };
  const principal: AuthenticatedPrincipal = {
    id: doctorId,
    roleAssignments: [{ role, ...scope, active: true }],
    clinicMemberships: [{ ...scope, active: true }],
    clinicalQualifications: hasPhysician ? [{ type: "PHYSICIAN", ...scope, active: true }] : [],
  };
  return { resolve: vi.fn().mockResolvedValue(principal) };
}

function createGateway(): ClinicalGateway {
  return {
    checkReady: vi.fn().mockResolvedValue(undefined),
    searchPatientCandidates: vi.fn().mockResolvedValue([]),
    getPatientCandidate: vi.fn(),
    registerPatient: vi.fn(),
    startEncounter: vi.fn(),
    getEncounter: vi.fn().mockResolvedValue({
      id: "encounter-100",
      patientId: "patient-100",
      status: "in-progress",
      startedAt: "2026-09-28T00:00:00.000Z",
    }),
    getDoctorWorkspace: vi.fn(),
    syncFormalNote: vi.fn().mockResolvedValue({
      documentReferenceId: "doc-ref-100",
      status: "current",
      docStatus: "final",
    }),
  };
}

function createNoteDraft(revisionNo: number, subjective = "初始主诉"): EncounterNoteDraft {
  return {
    id: "note-100",
    encounterId: "encounter-100",
    patientId: "patient-100",
    status: "draft",
    reviewState: "not_submitted",
    formalState: "confirmed",
    confirmation: { currentRevisionNo: revisionNo },
    version: revisionNo + 1,
    authorId: "doctor-1",
    provenance: {
      sourceType: "manual",
      authorId: "doctor-1",
      contentHash: "d".repeat(64),
      updatedAt: "2026-09-28T02:00:00.000Z",
    },
    subjective,
    updatedAt: "2026-09-28T02:00:00.000Z",
  };
}

function createRevision(revisionNo: number, subjective: string, predecessorId?: string): EncounterNoteRevision {
  return {
    id: `rev-${revisionNo}`,
    noteId: "note-100",
    encounterId: "encounter-100",
    patientId: "patient-100",
    revisionNo,
    ...(predecessorId ? { predecessorRevisionId: predecessorId } : {}),
    subjective,
    contentHash: "e".repeat(64),
    confirmedBy: "doctor-1",
    createdAt: "2026-09-28T02:00:00.000Z",
  };
}

function createMockRepository() {
  const revisions: EncounterNoteRevision[] = [createRevision(0, "初始主诉")];
  const keys = new Map<string, { revision: EncounterNoteRevision; body: string }>();
  let currentRevision = 0;
  let currentSubjective = "初始主诉";

  const correctNote = vi.fn(async (input: CorrectEncounterNoteInput) => {
    const serialized = JSON.stringify(input.correction);
    const existing = keys.get(input.idempotencyKey);
    if (existing) {
      if (existing.body !== serialized) {
        throw new AppError(409, "IDEMPOTENCY_KEY_REUSED", "同一幂等键不能用于不同内容", false);
      }
      return {
        revision: existing.revision,
        note: createNoteDraft(currentRevision, currentSubjective),
        replayed: true,
      };
    }
    if (input.correction.expectedRevisionNo !== currentRevision) {
      throw new AppError(409, "NOTE_VERSION_CONFLICT", "病历已被补正，请刷新修订链", false);
    }
    currentRevision += 1;
    currentSubjective = input.correction.subjective ?? currentSubjective;
    const newRev = createRevision(currentRevision, currentSubjective, `rev-${currentRevision - 1}`);
    revisions.push(newRev);
    keys.set(input.idempotencyKey, { revision: newRev, body: serialized });
    return {
      revision: newRev,
      note: createNoteDraft(currentRevision, currentSubjective),
      replayed: false,
    };
  });

  return {
    findDraft: vi.fn(async () => createNoteDraft(currentRevision, currentSubjective)),
    findDraftSummaries: vi.fn().mockResolvedValue([]),
    saveDraft: vi.fn(),
    confirmNote: vi.fn(async (input: ConfirmEncounterNoteInput) => {
      return {
        revision: revisions[0]!,
        note: createNoteDraft(0, currentSubjective),
        replayed: false,
      };
    }),
    correctNote,
    listRevisions: vi.fn(async () => [...revisions]),
    revisions,
  };
}

function createMockAudit(failTimes = 0) {
  const events: ClinicalRecordAuditInput[] = [];
  let remainingFailures = failTimes;

  return {
    events,
    hasUnresolvedNoteCorrection: vi.fn(async (input: {
      tenantId: string;
      clinicId: string;
      patientId: string;
      encounterId: string;
      actorId: string;
      operationId: string;
    }) => {
      const byOp = new Map<string, Set<string>>();
      for (const ev of events) {
        if (
          ev.action !== "NOTE_CORRECTION" ||
          !ev.operationId ||
          (ev.operationId === input.operationId && ev.actorId === input.actorId) ||
          ev.tenantId !== input.tenantId ||
          ev.clinicId !== input.clinicId ||
          ev.patientId !== input.patientId ||
          ev.encounterId !== input.encounterId
        ) {
          continue;
        }
        const key = `${ev.operationId}:${ev.actorId}`;
        const set = byOp.get(key) ?? new Set<string>();
        set.add(ev.outcome);
        byOp.set(key, set);
      }
      return [...byOp.values()].some(
        (outcomes) =>
          !outcomes.has("SUCCEEDED") &&
          (outcomes.has("OUTCOME_UNKNOWN") ||
            (outcomes.has("ATTEMPTED") && !outcomes.has("FAILED"))),
      );
    }),
    append: vi.fn(async (input: ClinicalRecordAuditInput) => {
      if (input.outcome === "SUCCEEDED" && remainingFailures > 0) {
        remainingFailures -= 1;
        throw new Error("Simulated terminal audit disk partition full failure");
      }
      events.push(input);
    }),
    findNoteOperationOutcome: vi.fn(async (input: {
      tenantId: string;
      clinicId: string;
      patientId: string;
      encounterId: string;
      actorId: string;
      operationId: string;
      action: string;
    }) => {
      const matches = events.filter(
        (ev) =>
          ev.operationId === input.operationId &&
          ev.action === input.action &&
          ev.tenantId === input.tenantId &&
          ev.clinicId === input.clinicId &&
          ev.actorId === input.actorId &&
          ev.patientId === input.patientId &&
          ev.encounterId === input.encounterId,
      );
      if (matches.length === 0) return { status: "NOT_FOUND" as const };
      if (matches.some((ev) => ev.outcome === "SUCCEEDED")) {
        const succ = matches.find((ev) => ev.outcome === "SUCCEEDED")!;
        return { status: "SUCCEEDED" as const, ...(succ.resourceId ? { resourceId: succ.resourceId } : {}) };
      }
      if (matches.some((ev) => ev.outcome === "OUTCOME_UNKNOWN")) {
        return { status: "OUTCOME_UNKNOWN" as const };
      }
      if (matches.some((ev) => ev.outcome === "FAILED")) {
        return { status: "FAILED" as const };
      }
      return { status: "OUTCOME_UNKNOWN" as const };
    }),
  };
}

function setupTestApp(
  repo = createMockRepository(),
  audit = createMockAudit(0),
  resolver = createPrincipalResolver("DOCTOR", true),
  clinicalGateway = createGateway(),
) {
  const app = buildApp({
    clinicalGateway,
    encounterNoteRepository: repo,
    clinicalRecordAuditRepository: audit,
    clinicalAuditOperationKey: operationKey,
    principalResolver: resolver,
  });
  apps.push(app);
  return { app, repo, audit, clinicalGateway };
}

const validHeaders = {
  "x-tenant-id": "tenant-a",
  "x-clinic-id": "clinic-a",
};

describe("Independent Review Probe VR-028603 (Exact SHA 6f81237e)", () => {
  it("CC-01: rejects note confirmation when actor is NURSE (403) and writes zero", async () => {
    const { app, repo } = setupTestApp(
      undefined,
      undefined,
      createPrincipalResolver("NURSE", false),
    );
    const res = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-100/note-confirm",
      headers: { ...validHeaders, "idempotency-key": "nurse-confirm-key" },
      payload: {},
    });
    expect(res.statusCode).toBe(403);
    expect(repo.confirmNote).not.toHaveBeenCalled();
  });

  it("CC-01: fails closed on pre-write audit error for note confirmation (503)", async () => {
    const audit = createMockAudit(0);
    audit.append = vi.fn().mockRejectedValue(new Error("Audit disk failure before write"));
    const { app, repo } = setupTestApp(undefined, audit);
    const res = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-100/note-confirm",
      headers: { ...validHeaders, "idempotency-key": "preaudit-fail-key" },
      payload: {},
    });
    expect(res.statusCode).toBe(503);
    expect(res.json().error.code).toBe("CLINICAL_AUDIT_WRITE_FAILED");
    expect(repo.confirmNote).not.toHaveBeenCalled();
  });

  it("CC-06 / R2-F01 Closure: unknown outcome on note correction locks out new replacement keys (409) and prevents extra revisions", async () => {
    const audit = createMockAudit(1); // 1 terminal audit failure
    const { app, repo } = setupTestApp(undefined, audit);

    // Step 1: Doctor submits first correction with key-1
    const firstRes = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-100/note-corrections",
      headers: { ...validHeaders, "idempotency-key": "amendment-key-alpha" },
      payload: {
        subjective: "第一版更正主诉",
        reasonCode: "CLINICAL_CORRECTION",
        reasonDetail: "初次修正",
        expectedRevisionNo: 0,
      },
    });

    expect(firstRes.statusCode).toBe(503);
    expect(firstRes.json().error.code).toBe("CLINICAL_WRITE_OUTCOME_UNKNOWN");
    expect(repo.revisions).toHaveLength(2); // Initial (rev 0) + first amendment (rev 1)
    expect(repo.correctNote).toHaveBeenCalledTimes(1);

    // Step 2: Doctor attempts to submit with a different key-2 and incremented revision 1
    const secondRes = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-100/note-corrections",
      headers: { ...validHeaders, "idempotency-key": "amendment-key-beta" },
      payload: {
        subjective: "第二版替换主诉（盲重试）",
        reasonCode: "CLINICAL_CORRECTION",
        reasonDetail: "换键提交",
        expectedRevisionNo: 1,
      },
    });

    expect(secondRes.statusCode).toBe(409);
    expect(secondRes.json().error.code).toBe("CLINICAL_NOTE_OPERATION_PENDING");
    // CRITICAL: correctNote MUST NOT be called a second time!
    expect(repo.correctNote).toHaveBeenCalledTimes(1);
    expect(repo.revisions).toHaveLength(2); // Still only rev 0 and rev 1, no duplicate revision!

    // Step 3: A different doctor attempts to submit with key-3
    const { app: otherDoctorApp } = setupTestApp(
      repo,
      audit,
      createPrincipalResolver("DOCTOR", true, "doctor-2"),
    );
    const thirdRes = await otherDoctorApp.inject({
      method: "POST",
      url: "/v1/encounters/encounter-100/note-corrections",
      headers: { ...validHeaders, "idempotency-key": "amendment-key-gamma" },
      payload: {
        subjective: "第三位医生介入",
        reasonCode: "CLINICAL_CORRECTION",
        reasonDetail: "跨医生并发补正",
        expectedRevisionNo: 1,
      },
    });
    expect(thirdRes.statusCode).toBe(409);
    expect(thirdRes.json().error.code).toBe("CLINICAL_NOTE_OPERATION_PENDING");
    expect(repo.correctNote).toHaveBeenCalledTimes(1);
    expect(repo.revisions).toHaveLength(2);
  });

  it("CC-06 / R2-F01 Closure: original correction key can safely replay to recover and sync", async () => {
    const audit = createMockAudit(1);
    const { app, repo, clinicalGateway } = setupTestApp(undefined, audit);

    // Initial attempt fails terminal audit -> 503
    const firstRes = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-100/note-corrections",
      headers: { ...validHeaders, "idempotency-key": "amendment-key-replayable" },
      payload: {
        subjective: "待重放的更正主诉",
        reasonCode: "CLINICAL_CORRECTION",
        reasonDetail: "记录原因",
        expectedRevisionNo: 0,
      },
    });
    expect(firstRes.statusCode).toBe(503);

    // Replay with identical key
    const replayRes = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-100/note-corrections",
      headers: { ...validHeaders, "idempotency-key": "amendment-key-replayable" },
      payload: {
        subjective: "待重放的更正主诉",
        reasonCode: "CLINICAL_CORRECTION",
        reasonDetail: "记录原因",
        expectedRevisionNo: 0,
      },
    });

    expect(replayRes.statusCode).toBe(200);
    expect(replayRes.json().data.replayed).toBe(true);
    expect(repo.revisions).toHaveLength(2); // No duplicate revisions created!
    expect(clinicalGateway.syncFormalNote).toHaveBeenCalledTimes(2); // FHIR synced on replay
  });

  it("CC-06 / R2-F01 Closure: dedicated note-correction readback endpoint works and segregates actions", async () => {
    const audit = createMockAudit(1);
    const { app } = setupTestApp(undefined, audit);

    // Trigger outcome unknown
    await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-100/note-corrections",
      headers: { ...validHeaders, "idempotency-key": "amendment-key-readback" },
      payload: {
        subjective: "待核对更正主诉",
        reasonCode: "CLINICAL_CORRECTION",
        reasonDetail: "测试说明",
        expectedRevisionNo: 0,
      },
    });

    // Check correction readback endpoint
    const corrReadRes = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-100/note-correction-operations/amendment-key-readback",
      headers: validHeaders,
    });
    expect(corrReadRes.statusCode).toBe(200);
    expect(corrReadRes.json().data.status).toBe("OUTCOME_UNKNOWN");

    // Check confirmation readback endpoint with correction key (MUST be 404 because action is NOTE_CONFIRM, not NOTE_CORRECTION)
    const confReadRes = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-100/note-confirm-operations/amendment-key-readback",
      headers: validHeaders,
    });
    expect(confReadRes.statusCode).toBe(404);
    expect(confReadRes.json().error.code).toBe("CLINICAL_NOTE_OPERATION_NOT_FOUND");
  });

  it("CC-05: rejects cross-tenant/cross-clinic requests on note corrections and readbacks", async () => {
    const { app } = setupTestApp();
    const badTenantHeaders = { "x-tenant-id": "tenant-other", "x-clinic-id": "clinic-a" };

    const corrRes = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-100/note-corrections",
      headers: { ...badTenantHeaders, "idempotency-key": "cross-tenant-corr" },
      payload: {
        subjective: "非法跨租户",
        reasonCode: "CLINICAL_CORRECTION",
        reasonDetail: "越权测试",
        expectedRevisionNo: 0,
      },
    });
    expect(corrRes.statusCode).toBe(403);

    const readRes = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-100/note-correction-operations/some-key",
      headers: badTenantHeaders,
    });
    expect(readRes.statusCode).toBe(403);
  });
});
