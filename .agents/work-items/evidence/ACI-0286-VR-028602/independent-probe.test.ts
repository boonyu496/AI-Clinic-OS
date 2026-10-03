/**
 * Independent review probe for ACI-0286 / VR-028602.
 * This file is reviewer evidence only and is not part of the candidate.
 */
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
const operationKey = "reviewer-note-audit-operation-key-not-a-fixture";

afterEach(async () => {
  await Promise.all(apps.splice(0).map(async (app) => app.close()));
});

function doctor(): PrincipalResolver {
  const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };
  const principal: AuthenticatedPrincipal = {
    id: "doctor-1",
    roleAssignments: [{ role: "DOCTOR", ...scope, active: true }],
    clinicMemberships: [{ ...scope, active: true }],
    clinicalQualifications: [{ type: "PHYSICIAN", ...scope, active: true }],
  };
  return { resolve: vi.fn().mockResolvedValue(principal) };
}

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
    getDoctorWorkspace: vi.fn(),
    syncFormalNote: vi.fn().mockResolvedValue({
      documentReferenceId: "doc-ref-1",
      status: "current",
      docStatus: "final",
    }),
  };
}

function note(revisionNo: number, subjective: string): EncounterNoteDraft {
  return {
    id: "note-1",
    encounterId: "encounter-7",
    patientId: "patient-7",
    status: "draft",
    reviewState: "not_submitted",
    formalState: "confirmed",
    confirmation: { currentRevisionNo: revisionNo },
    version: revisionNo + 1,
    authorId: "doctor-1",
    provenance: {
      sourceType: "manual",
      authorId: "doctor-1",
      contentHash: "b".repeat(64),
      updatedAt: "2026-09-28T01:00:00.000Z",
    },
    subjective,
    updatedAt: "2026-09-28T01:00:00.000Z",
  };
}

function revision(
  revisionNo: number,
  subjective: string,
  predecessor?: string,
): EncounterNoteRevision {
  return {
    id: `revision-${revisionNo}`,
    noteId: "note-1",
    encounterId: "encounter-7",
    patientId: "patient-7",
    revisionNo,
    ...(predecessor ? { predecessorRevisionId: predecessor } : {}),
    subjective,
    contentHash: "c".repeat(64),
    confirmedBy: "doctor-1",
    createdAt: "2026-09-28T01:00:00.000Z",
  };
}

function statefulRepository(): EncounterNoteRepository & {
  revisions: EncounterNoteRevision[];
} {
  const revisions: EncounterNoteRevision[] = [revision(0, "初始主诉")];
  const byKey = new Map<string, { revision: EncounterNoteRevision; body: string }>();
  let current = 0;
  let subjective = "初始主诉";

  const correctNote = vi.fn(async (input: CorrectEncounterNoteInput) => {
    const body = JSON.stringify(input.correction);
    const existing = byKey.get(input.idempotencyKey);
    if (existing) {
      if (existing.body !== body) {
        throw new AppError(
          409,
          "IDEMPOTENCY_KEY_REUSED",
          "同一幂等键不能用于不同病历内容。",
          false,
        );
      }
      return { revision: existing.revision, note: note(current, subjective), replayed: true };
    }
    if (input.correction.expectedRevisionNo !== current) {
      throw new AppError(
        409,
        "NOTE_VERSION_CONFLICT",
        "病历已被他人补正，请刷新修订链后重试。",
        false,
      );
    }
    current += 1;
    subjective = input.correction.subjective ?? subjective;
    const created = revision(current, subjective, `revision-${current - 1}`);
    revisions.push(created);
    byKey.set(input.idempotencyKey, { revision: created, body });
    return { revision: created, note: note(current, subjective), replayed: false };
  });

  return {
    findDraft: vi.fn(async () => note(current, subjective)),
    findDraftSummaries: vi.fn().mockResolvedValue([]),
    saveDraft: vi.fn(),
    confirmNote: vi.fn(async (input: ConfirmEncounterNoteInput) => {
      if (current > 0 || byKey.size > 0) {
        throw new AppError(
          409,
          "NOTE_ALREADY_CONFIRMED",
          "病历已处于确认状态，不能重复确认；修改请使用补正端点。",
          false,
        );
      }
      byKey.set(input.idempotencyKey, {
        revision: revisions[0]!,
        body: input.idempotencyKey,
      });
      return {
        revision: revisions[0]!,
        note: note(0, subjective),
        replayed: false,
      };
    }),
    correctNote,
    listRevisions: vi.fn(async () => [...revisions]),
    revisions,
  };
}

function auditSink(failTerminalTimes: number): ClinicalRecordAuditRepository & {
  events: ClinicalRecordAuditInput[];
} {
  const events: ClinicalRecordAuditInput[] = [];
  let remaining = failTerminalTimes;
  return {
    events,
    append: vi.fn(async (input: ClinicalRecordAuditInput) => {
      if (input.outcome === "SUCCEEDED" && remaining > 0) {
        remaining -= 1;
        throw new Error("commit receipt dropped after local amendment");
      }
      events.push(input);
    }),
    findNoteOperationOutcome: vi.fn(async (input) => {
      const matches = events.filter(
        (event) =>
          event.operationId === input.operationId &&
          event.action === input.action &&
          event.tenantId === input.tenantId &&
          event.clinicId === input.clinicId &&
          event.actorId === input.actorId,
      );
      const rank = (outcome: string) =>
        outcome === "SUCCEEDED" ? 0 : outcome === "OUTCOME_UNKNOWN" ? 1 : outcome === "FAILED" ? 2 : 3;
      matches.sort((left, right) => rank(left.outcome) - rank(right.outcome));
      const found = matches[0];
      if (!found) return { status: "NOT_FOUND" as const };
      if (found.outcome === "SUCCEEDED") {
        return {
          status: "SUCCEEDED" as const,
          ...(found.resourceId ? { resourceId: found.resourceId } : {}),
        };
      }
      if (found.outcome === "FAILED") return { status: "FAILED" as const };
      return { status: "OUTCOME_UNKNOWN" as const };
    }),
  };
}

function appFor(
  repository: EncounterNoteRepository,
  audit: ClinicalRecordAuditRepository,
  clinicalGateway = gateway(),
) {
  const app = buildApp({
    clinicalGateway,
    encounterNoteRepository: repository,
    clinicalRecordAuditRepository: audit,
    clinicalAuditOperationKey: operationKey,
    principalResolver: doctor(),
  });
  apps.push(app);
  return { app, clinicalGateway };
}

const headers = {
  "x-tenant-id": "tenant-a",
  "x-clinic-id": "clinic-a",
};

describe("ACI-0286 independent correction outcome probe", () => {
  it("rejects a pre-write audit outage before any local correction", async () => {
    const repository = statefulRepository();
    const audit = auditSink(0);
    audit.append = vi.fn(async () => {
      throw new Error("wal segment missing on audit volume");
    });
    const { app, clinicalGateway } = appFor(repository, audit);

    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/note-corrections",
      headers: { ...headers, "idempotency-key": "amend-prewrite-variant" },
      payload: {
        subjective: "核对后的主诉",
        reasonCode: "CLINICAL_CORRECTION",
        reasonDetail: "补正说明甲",
        expectedRevisionNo: 0,
      },
    });

    expect(response.statusCode).toBe(503);
    expect(response.json().error.code).toBe("CLINICAL_AUDIT_WRITE_FAILED");
    expect(repository.correctNote).not.toHaveBeenCalled();
    expect(clinicalGateway.syncFormalNote).not.toHaveBeenCalled();
    expect(repository.revisions).toHaveLength(1);
  });

  it("appends another amendment when a new key follows an unknown correction", async () => {
    const repository = statefulRepository();
    const audit = auditSink(1);
    const { app } = appFor(repository, audit);

    const first = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/note-corrections",
      headers: { ...headers, "idempotency-key": "amend-original-key" },
      payload: {
        subjective: "第一次补正主诉",
        reasonCode: "CLINICAL_CORRECTION",
        reasonDetail: "补正说明甲",
        expectedRevisionNo: 0,
      },
    });
    const second = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/note-corrections",
      headers: { ...headers, "idempotency-key": "amend-replacement-key" },
      payload: {
        subjective: "等价变体主诉",
        reasonCode: "CLINICAL_CORRECTION",
        reasonDetail: "补正说明乙",
        expectedRevisionNo: 1,
      },
    });

    expect(first.statusCode).toBe(503);
    expect(first.json().error.code).toBe("CLINICAL_WRITE_OUTCOME_UNKNOWN");
    expect(second.statusCode).toBe(200);
    expect(second.json().data.revision.revisionNo).toBe(2);
    expect(second.json().data.replayed).toBe(false);
    expect(repository.revisions.map((item) => item.revisionNo)).toEqual([0, 1, 2]);
    expect(repository.correctNote).toHaveBeenCalledTimes(2);
  });

  it("replays the original correction key without a second revision", async () => {
    const repository = statefulRepository();
    const audit = auditSink(1);
    const { app, clinicalGateway } = appFor(repository, audit);
    const payload = {
      subjective: "第一次补正主诉",
      reasonCode: "CLINICAL_CORRECTION",
      reasonDetail: "补正说明甲",
      expectedRevisionNo: 0,
    };

    const first = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/note-corrections",
      headers: { ...headers, "idempotency-key": "amend-original-key" },
      payload,
    });
    const replay = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/note-corrections",
      headers: { ...headers, "idempotency-key": "amend-original-key" },
      payload,
    });

    expect(first.statusCode).toBe(503);
    expect(replay.statusCode).toBe(200);
    expect(replay.json().data.replayed).toBe(true);
    expect(repository.revisions).toHaveLength(2);
    expect(clinicalGateway.syncFormalNote).toHaveBeenCalledTimes(2);
  });

  it("does not expose a correction readback for the original operation", async () => {
    const repository = statefulRepository();
    const audit = auditSink(1);
    const { app } = appFor(repository, audit);
    await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/note-corrections",
      headers: { ...headers, "idempotency-key": "amend-original-key" },
      payload: {
        subjective: "第一次补正主诉",
        reasonCode: "CLINICAL_CORRECTION",
        reasonDetail: "补正说明甲",
        expectedRevisionNo: 0,
      },
    });

    const correctionRead = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-7/note-correction-operations/amend-original-key",
      headers,
    });
    const confirmRead = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-7/note-confirm-operations/amend-original-key",
      headers,
    });

    expect(correctionRead.statusCode).toBe(404);
    expect(confirmRead.statusCode).toBe(404);
    expect(confirmRead.json().error.code).toBe("CLINICAL_NOTE_OPERATION_NOT_FOUND");
    expect(audit.findNoteOperationOutcome).toHaveBeenCalledWith(
      expect.objectContaining({ action: "NOTE_CONFIRM" }),
    );
  });

  it("treats a different post-write platform timeout as unknown and keeps one confirm", async () => {
    const repository = statefulRepository();
    repository.confirmNote = vi.fn(async () => ({
      revision: revision(0, "初始主诉"),
      note: note(0, "初始主诉"),
      replayed: false,
    }));
    const audit = auditSink(0);
    const clinicalGateway = gateway();
    vi.mocked(clinicalGateway.syncFormalNote!).mockRejectedValueOnce(
      new AppError(502, "CLINICAL_PLATFORM_TIMEOUT", "medplum ack missing", true),
    );
    const { app } = appFor(repository, audit, clinicalGateway);

    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-7/note-confirm",
      headers: { ...headers, "idempotency-key": "confirm-timeout-variant" },
      payload: {},
    });

    expect(response.statusCode).toBe(503);
    expect(response.json().error.code).toBe("CLINICAL_WRITE_OUTCOME_UNKNOWN");
    expect(repository.confirmNote).toHaveBeenCalledTimes(1);
    expect(audit.events.at(-1)?.outcome).toBe("OUTCOME_UNKNOWN");
  });
});
