import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { AppError } from "../errors.js";
import type { SaveEncounterNoteDraftInput } from "../ports/encounter-note-repository.js";
import {
  PostgresEncounterNoteRepository,
  PostgresSqlDatabase,
  SqlTransactionCommitUnknownError,
  type SqlExecutor,
  type TransactionalSqlExecutor,
} from "./encounter-note-repository.js";

const baseInput: SaveEncounterNoteDraftInput = {
  context: { tenantId: "tenant-a", clinicId: "clinic-a" },
  encounterId: "encounter-1",
  patientId: "patient-1",
  authorId: "dev-clinician-1",
  idempotencyKey: "note-request-1",
  correlationId: "correlation-1",
  draft: { subjective: "咳嗽两天" },
};

function contentHash(input: SaveEncounterNoteDraftInput): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        subjective: input.draft.subjective ?? null,
        objective: input.draft.objective ?? null,
        assessment: input.draft.assessment ?? null,
        plan: input.draft.plan ?? null,
      }),
    )
    .digest("hex");
}

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101",
    encounter_id: "encounter-1",
    patient_id: "patient-1",
    status: "draft",
    version: 1,
    author_id: "dev-clinician-1",
    subjective: "咳嗽两天",
    objective: null,
    assessment: null,
    plan: null,
    content_hash: contentHash(baseInput),
    idempotency_key_hash: "a".repeat(64),
    formal_state: "DRAFT",
    current_revision_no: null,
    last_correlation_id: "correlation-1",
    created_at: new Date("2026-08-17T00:00:00.000Z"),
    updated_at: new Date("2026-08-17T00:00:00.000Z"),
    ...overrides,
  };
}

function database(
  responses: Array<{ rows: unknown[] }>,
): TransactionalSqlExecutor & { query: ReturnType<typeof vi.fn> } {
  const query = vi.fn();
  for (const response of responses) query.mockResolvedValueOnce(response);
  return { query, transaction: async (work) => work({ query } as SqlExecutor) };
}

describe("PostgresEncounterNoteRepository", () => {
  it("restores only the scoped encounter draft and records a minimized view audit event", async () => {
    const db = database([{ rows: [row()] }, { rows: [] }]);
    const repository = new PostgresEncounterNoteRepository(db);

    await expect(
      repository.findDraft({
        context: baseInput.context,
        encounterId: baseInput.encounterId,
        patientId: baseInput.patientId,
        actorId: baseInput.authorId,
        correlationId: baseInput.correlationId,
      }),
    ).resolves.toMatchObject({
      id: row().id,
      subjective: "咳嗽两天",
      version: 1,
      reviewState: "not_submitted",
      formalState: "blocked",
      provenance: {
        sourceType: "manual",
        authorId: "dev-clinician-1",
        contentHash: contentHash(baseInput),
      },
    });

    expect(db.query).toHaveBeenCalledTimes(2);
    const selectValues = db.query.mock.calls[0]?.[1] as unknown[];
    expect(selectValues).toEqual([
      "tenant-a",
      "clinic-a",
      "encounter-1",
      "patient-1",
    ]);
    const auditSql = db.query.mock.calls[1]?.[0] as string;
    const auditValues = db.query.mock.calls[1]?.[1] as unknown[];
    expect(auditSql).toContain("clinical_audit_event");
    expect(auditValues).toContain("ENCOUNTER_NOTE_DRAFT_VIEWED");
    expect(auditValues).not.toContain("咳嗽两天");
    expect(auditValues).toContain(contentHash(baseInput));
  });

  it("returns only scoped historical draft status without selecting clinical text", async () => {
    const db = database([
      {
        rows: [
          {
            encounter_id: "encounter-older",
            status: "draft",
            version: 3,
            updated_at: new Date("2026-08-18T00:00:00.000Z"),
          },
        ],
      },
    ]);
    const repository = new PostgresEncounterNoteRepository(db);

    await expect(
      repository.findDraftSummaries({
        context: baseInput.context,
        patientId: baseInput.patientId,
        encounterIds: ["encounter-older", "encounter-newer"],
      }),
    ).resolves.toEqual([
      {
        encounterId: "encounter-older",
        status: "draft",
        version: 3,
        updatedAt: "2026-08-18T00:00:00.000Z",
      },
    ]);
    const sql = db.query.mock.calls[0]?.[0] as string;
    const values = db.query.mock.calls[0]?.[1] as unknown[];
    expect(sql).toContain("tenant_id = $1");
    expect(sql).toContain("clinic_id = $2");
    expect(sql).toContain("patient_id = $3");
    expect(sql).not.toContain("subjective");
    expect(values).toEqual([
      "tenant-a",
      "clinic-a",
      "patient-1",
      ["encounter-older", "encounter-newer"],
    ]);
  });

  it("does not query draft data for an empty history", async () => {
    const db = database([]);
    const repository = new PostgresEncounterNoteRepository(db);

    await expect(
      repository.findDraftSummaries({
        context: baseInput.context,
        patientId: baseInput.patientId,
        encounterIds: [],
      }),
    ).resolves.toEqual([]);
    expect(db.query).not.toHaveBeenCalled();
  });

  it("creates a draft and records an audit event that contains no clinical text", async () => {
    const db = database([
      { rows: [] },
      { rows: [] },
      { rows: [row()] },
      { rows: [] },
    ]);
    const repository = new PostgresEncounterNoteRepository(db);

    await expect(repository.saveDraft(baseInput)).resolves.toMatchObject({
      status: "draft",
      version: 1,
    });
    expect(db.query).toHaveBeenCalledTimes(4);
    const auditSql = db.query.mock.calls[3]?.[0] as string;
    const auditValues = db.query.mock.calls[3]?.[1] as unknown[];
    expect(auditSql).toContain("clinical_audit_event");
    expect(auditValues).not.toContain("咳嗽两天");
    expect(auditValues).toContain(contentHash(baseInput));
  });

  it("returns the original result for an identical idempotency replay without a second audit event", async () => {
    const db = database([{ rows: [row()] }]);
    const repository = new PostgresEncounterNoteRepository(db);

    await expect(repository.saveDraft(baseInput)).resolves.toMatchObject({
      id: row().id,
      version: 1,
    });
    expect(db.query).toHaveBeenCalledTimes(1);
  });

  it("refuses a reused idempotency key with a different clinical payload", async () => {
    const db = database([{ rows: [row()] }]);
    const repository = new PostgresEncounterNoteRepository(db);

    await expect(
      repository.saveDraft({ ...baseInput, draft: { subjective: "发热三天" } }),
    ).rejects.toMatchObject<AppError>({
      code: "IDEMPOTENCY_KEY_REUSED",
      statusCode: 409,
    });
  });

  it("requires the exact current version before updating an existing draft", async () => {
    const existing = row({ version: 2 });
    const withoutVersionRepository = new PostgresEncounterNoteRepository(
      database([{ rows: [] }, { rows: [existing] }]),
    );
    const staleVersionRepository = new PostgresEncounterNoteRepository(
      database([{ rows: [] }, { rows: [existing] }]),
    );

    await expect(
      withoutVersionRepository.saveDraft({
        ...baseInput,
        draft: { subjective: "咳嗽好转" },
      }),
    ).rejects.toMatchObject<AppError>({
      code: "NOTE_VERSION_REQUIRED",
      statusCode: 409,
    });
    await expect(
      staleVersionRepository.saveDraft({
        ...baseInput,
        draft: { subjective: "咳嗽好转", expectedVersion: 1 },
      }),
    ).rejects.toMatchObject<AppError>({
      code: "NOTE_VERSION_CONFLICT",
      statusCode: 409,
    });
  });

  it("rejects saving draft when note is already confirmed with 409 NOTE_ALREADY_CONFIRMED", async () => {
    const existing = row({
      version: 1,
      formal_state: "CLINICIAN_CONFIRMED",
      current_revision_no: 0,
    });
    const repository = new PostgresEncounterNoteRepository(
      database([{ rows: [] }, { rows: [existing] }]),
    );

    await expect(
      repository.saveDraft({
        ...baseInput,
        draft: { subjective: "改写已确认病历", expectedVersion: 1 },
      }),
    ).rejects.toMatchObject<AppError>({
      code: "NOTE_ALREADY_CONFIRMED",
      statusCode: 409,
    });
  });

  it("rejects saving draft when note is entered in error with 409 NOTE_ALREADY_CONFIRMED", async () => {
    const existing = row({
      version: 2,
      formal_state: "ENTERED_IN_ERROR",
      current_revision_no: 1,
    });
    const repository = new PostgresEncounterNoteRepository(
      database([{ rows: [] }, { rows: [existing] }]),
    );

    await expect(
      repository.saveDraft({
        ...baseInput,
        draft: { subjective: "改写作废病历", expectedVersion: 2 },
      }),
    ).rejects.toMatchObject<AppError>({
      code: "NOTE_ALREADY_CONFIRMED",
      statusCode: 409,
    });
  });

  it("confirms a draft via confirmNote, creates revision 0, and records audit", async () => {
    const draft = row();
    const rev0 = {
      id: "9caa5868-e2ad-4e1a-95b9-85c6f4e0c102",
      note_id: draft.id,
      encounter_id: "encounter-1",
      patient_id: "patient-1",
      revision_no: 0,
      predecessor_revision_id: null,
      subjective: "咳嗽两天",
      objective: null,
      assessment: null,
      plan: null,
      content_hash: contentHash(baseInput),
      reason_code: null,
      reason_detail: null,
      confirmed_by: "dev-clinician-1",
      created_at: new Date("2026-08-17T00:05:00.000Z"),
    };
    const confirmedDraft = row({
      formal_state: "CLINICIAN_CONFIRMED",
      current_revision_no: 0,
    });
    const db = database([
      { rows: [] }, // replay check
      { rows: [draft] }, // lock draft
      { rows: [rev0] }, // insert revision 0
      { rows: [confirmedDraft] }, // update draft
      { rows: [] }, // insert audit
    ]);
    const repository = new PostgresEncounterNoteRepository(db);

    const result = await repository.confirmNote({
      context: baseInput.context,
      encounterId: "encounter-1",
      patientId: "patient-1",
      actorId: "dev-clinician-1",
      idempotencyKey: "confirm-key-1",
      correlationId: "correlation-1",
    });

    expect(result.replayed).toBe(false);
    expect(result.note.formalState).toBe("confirmed");
    expect(result.note.confirmation).toEqual({ currentRevisionNo: 0 });
    expect(result.revision.revisionNo).toBe(0);
    expect(result.revision.reasonCode).toBeUndefined();
    expect(db.query).toHaveBeenCalledTimes(5);
  });

  it("rejects confirming an already confirmed note with 409 NOTE_ALREADY_CONFIRMED", async () => {
    const confirmedDraft = row({
      formal_state: "CLINICIAN_CONFIRMED",
      current_revision_no: 0,
    });
    const db = database([
      { rows: [] }, // replay check
      { rows: [confirmedDraft] }, // lock draft
    ]);
    const repository = new PostgresEncounterNoteRepository(db);

    await expect(
      repository.confirmNote({
        context: baseInput.context,
        encounterId: "encounter-1",
        patientId: "patient-1",
        actorId: "dev-clinician-1",
        idempotencyKey: "confirm-key-new",
        correlationId: "correlation-1",
      }),
    ).rejects.toMatchObject<AppError>({
      code: "NOTE_ALREADY_CONFIRMED",
      statusCode: 409,
    });
  });

  it("rejects replaying another clinician's confirmation key", async () => {
    const db = database([
      {
        rows: [
          {
            encounter_id: "encounter-1",
            patient_id: "patient-1",
            confirmed_by: "another-clinician",
          },
        ],
      },
    ]);
    const repository = new PostgresEncounterNoteRepository(db);

    await expect(
      repository.confirmNote({
        context: baseInput.context,
        encounterId: "encounter-1",
        patientId: "patient-1",
        actorId: "dev-clinician-1",
        idempotencyKey: "confirm-key-1",
        correlationId: "correlation-2",
      }),
    ).rejects.toMatchObject<AppError>({
      code: "IDEMPOTENCY_KEY_REUSED",
      statusCode: 409,
    });
    expect(db.query).toHaveBeenCalledOnce();
  });

  it("rejects confirming a voided note with 409 NOTE_ALREADY_VOIDED", async () => {
    const voidedDraft = row({
      formal_state: "ENTERED_IN_ERROR",
      current_revision_no: 1,
    });
    const db = database([
      { rows: [] }, // replay check
      { rows: [voidedDraft] }, // lock draft
    ]);
    const repository = new PostgresEncounterNoteRepository(db);

    await expect(
      repository.confirmNote({
        context: baseInput.context,
        encounterId: "encounter-1",
        patientId: "patient-1",
        actorId: "dev-clinician-1",
        idempotencyKey: "confirm-key-voided",
        correlationId: "correlation-1",
      }),
    ).rejects.toMatchObject<AppError>({
      code: "NOTE_ALREADY_VOIDED",
      statusCode: 409,
    });
  });

  it("appends a correction revision with predecessor link and updates draft version and revision", async () => {
    const confirmedDraft = row({
      formal_state: "CLINICIAN_CONFIRMED",
      current_revision_no: 0,
    });
    const rev0 = {
      id: "9caa5868-e2ad-4e1a-95b9-85c6f4e0c102",
      note_id: confirmedDraft.id,
      encounter_id: "encounter-1",
      patient_id: "patient-1",
      revision_no: 0,
      predecessor_revision_id: null,
      subjective: "咳嗽两天",
      objective: null,
      assessment: null,
      plan: null,
      content_hash: contentHash(baseInput),
      reason_code: null,
      reason_detail: null,
      confirmed_by: "dev-clinician-1",
      created_at: new Date("2026-08-17T00:05:00.000Z"),
    };
    const rev1 = {
      id: "acaa5868-e2ad-4e1a-95b9-85c6f4e0c103",
      note_id: confirmedDraft.id,
      encounter_id: "encounter-1",
      patient_id: "patient-1",
      revision_no: 1,
      predecessor_revision_id: rev0.id,
      subjective: "咳嗽三天伴发热",
      objective: null,
      assessment: null,
      plan: null,
      content_hash: "b".repeat(64),
      reason_code: "CLINICAL_CORRECTION",
      reason_detail: "补充发热病史",
      confirmed_by: "dev-clinician-1",
      created_at: new Date("2026-08-17T00:10:00.000Z"),
    };
    const updatedDraft = row({
      formal_state: "CLINICIAN_CONFIRMED",
      current_revision_no: 1,
      version: 2,
      subjective: "咳嗽三天伴发热",
    });
    const db = database([
      { rows: [] }, // replay check
      { rows: [confirmedDraft] }, // lock draft
      { rows: [rev0] }, // select predecessor revision
      { rows: [rev1] }, // insert revision 1
      { rows: [updatedDraft] }, // update draft
      { rows: [] }, // insert audit
    ]);
    const repository = new PostgresEncounterNoteRepository(db);

    const result = await repository.correctNote({
      context: baseInput.context,
      encounterId: "encounter-1",
      patientId: "patient-1",
      actorId: "dev-clinician-1",
      idempotencyKey: "correct-key-1",
      correction: {
        subjective: "咳嗽三天伴发热",
        reasonCode: "CLINICAL_CORRECTION",
        reasonDetail: "补充发热病史",
        expectedRevisionNo: 0,
      },
      correlationId: "correlation-1",
    });

    expect(result.replayed).toBe(false);
    expect(result.revision.revisionNo).toBe(1);
    expect(result.revision.predecessorRevisionId).toBe(rev0.id);
    expect(result.revision.reasonCode).toBe("CLINICAL_CORRECTION");
    expect(result.note.version).toBe(2);
    expect(result.note.confirmation).toEqual({ currentRevisionNo: 1 });
  });

  it("rejects correcting an unconfirmed note with 409 NOTE_NOT_CONFIRMED", async () => {
    const unconfirmedDraft = row();
    const db = database([
      { rows: [] }, // replay check
      { rows: [unconfirmedDraft] }, // lock draft
    ]);
    const repository = new PostgresEncounterNoteRepository(db);

    await expect(
      repository.correctNote({
        context: baseInput.context,
        encounterId: "encounter-1",
        patientId: "patient-1",
        actorId: "dev-clinician-1",
        idempotencyKey: "correct-key-new",
        correction: {
          subjective: "咳嗽三天",
          reasonCode: "CLINICAL_CORRECTION",
          reasonDetail: "修正",
          expectedRevisionNo: 0,
        },
        correlationId: "correlation-1",
      }),
    ).rejects.toMatchObject<AppError>({
      code: "NOTE_NOT_CONFIRMED",
      statusCode: 409,
    });
  });

  it("rejects correcting with revision mismatch with 409 NOTE_VERSION_CONFLICT", async () => {
    const confirmedDraft = row({
      formal_state: "CLINICIAN_CONFIRMED",
      current_revision_no: 1,
    });
    const db = database([
      { rows: [] }, // replay check
      { rows: [confirmedDraft] }, // lock draft
    ]);
    const repository = new PostgresEncounterNoteRepository(db);

    await expect(
      repository.correctNote({
        context: baseInput.context,
        encounterId: "encounter-1",
        patientId: "patient-1",
        actorId: "dev-clinician-1",
        idempotencyKey: "correct-key-mismatch",
        correction: {
          subjective: "咳嗽三天",
          reasonCode: "CLINICAL_CORRECTION",
          reasonDetail: "修正",
          expectedRevisionNo: 0,
        },
        correlationId: "correlation-1",
      }),
    ).rejects.toMatchObject<AppError>({
      code: "NOTE_VERSION_CONFLICT",
      statusCode: 409,
    });
  });

  it("sets formal_state to ENTERED_IN_ERROR when reasonCode is ENTERED_IN_ERROR", async () => {
    const confirmedDraft = row({
      formal_state: "CLINICIAN_CONFIRMED",
      current_revision_no: 0,
    });
    const rev0 = {
      id: "rev-0",
      note_id: confirmedDraft.id,
      encounter_id: "encounter-1",
      patient_id: "patient-1",
      revision_no: 0,
      predecessor_revision_id: null,
      subjective: "咳嗽两天",
      objective: null,
      assessment: null,
      plan: null,
      content_hash: contentHash(baseInput),
      reason_code: null,
      reason_detail: null,
      confirmed_by: "dev-clinician-1",
      created_at: new Date("2026-08-17T00:05:00.000Z"),
    };
    const rev1 = {
      id: "rev-1",
      note_id: confirmedDraft.id,
      encounter_id: "encounter-1",
      patient_id: "patient-1",
      revision_no: 1,
      predecessor_revision_id: rev0.id,
      subjective: null,
      objective: null,
      assessment: null,
      plan: null,
      content_hash: "0".repeat(64),
      reason_code: "ENTERED_IN_ERROR",
      reason_detail: "患者挂错科室，该病历整单作废",
      confirmed_by: "dev-clinician-1",
      created_at: new Date("2026-08-17T00:10:00.000Z"),
    };
    const voidedDraft = row({
      formal_state: "ENTERED_IN_ERROR",
      current_revision_no: 1,
      version: 2,
    });
    const db = database([
      { rows: [] }, // replay check
      { rows: [confirmedDraft] }, // lock draft
      { rows: [rev0] }, // select predecessor revision
      { rows: [rev1] }, // insert revision 1
      { rows: [voidedDraft] }, // update draft
      { rows: [] }, // insert audit
    ]);
    const repository = new PostgresEncounterNoteRepository(db);

    const result = await repository.correctNote({
      context: baseInput.context,
      encounterId: "encounter-1",
      patientId: "patient-1",
      actorId: "dev-clinician-1",
      idempotencyKey: "correct-void-1",
      correction: {
        reasonCode: "ENTERED_IN_ERROR",
        reasonDetail: "患者挂错科室，该病历整单作废",
        expectedRevisionNo: 0,
      },
      correlationId: "correlation-1",
    });

    expect(result.note.formalState).toBe("entered_in_error");
    expect(result.revision.reasonCode).toBe("ENTERED_IN_ERROR");
  });

  it("rejects correcting an already voided note with 409 NOTE_ALREADY_VOIDED", async () => {
    const voidedDraft = row({
      formal_state: "ENTERED_IN_ERROR",
      current_revision_no: 1,
    });
    const db = database([
      { rows: [] }, // replay check
      { rows: [voidedDraft] }, // lock draft
    ]);
    const repository = new PostgresEncounterNoteRepository(db);

    await expect(
      repository.correctNote({
        context: baseInput.context,
        encounterId: "encounter-1",
        patientId: "patient-1",
        actorId: "dev-clinician-1",
        idempotencyKey: "correct-key-voided",
        correction: {
          subjective: "试图修改已作废病历",
          reasonCode: "CLINICAL_CORRECTION",
          reasonDetail: "测试",
          expectedRevisionNo: 1,
        },
        correlationId: "correlation-1",
      }),
    ).rejects.toMatchObject<AppError>({
      code: "NOTE_ALREADY_VOIDED",
      statusCode: 409,
    });
  });

  it("lists all revisions in ascending revision_no order", async () => {
    const rev0 = {
      id: "rev-0",
      note_id: "note-1",
      encounter_id: "encounter-1",
      patient_id: "patient-1",
      revision_no: 0,
      predecessor_revision_id: null,
      subjective: "原病历",
      objective: null,
      assessment: null,
      plan: null,
      content_hash: "a".repeat(64),
      reason_code: null,
      reason_detail: null,
      confirmed_by: "doctor-1",
      created_at: new Date("2026-08-17T00:00:00.000Z"),
    };
    const rev1 = {
      id: "rev-1",
      note_id: "note-1",
      encounter_id: "encounter-1",
      patient_id: "patient-1",
      revision_no: 1,
      predecessor_revision_id: "rev-0",
      subjective: "补正病历",
      objective: null,
      assessment: null,
      plan: null,
      content_hash: "b".repeat(64),
      reason_code: "TYPO_FIX",
      reason_detail: "错别字",
      confirmed_by: "doctor-1",
      created_at: new Date("2026-08-17T00:10:00.000Z"),
    };
    const db = database([{ rows: [rev0, rev1] }]);
    const repository = new PostgresEncounterNoteRepository(db);

    const revisions = await repository.listRevisions({
      context: baseInput.context,
      encounterId: "encounter-1",
      patientId: "patient-1",
    });

    expect(revisions).toHaveLength(2);
    expect(revisions[0].revisionNo).toBe(0);
    expect(revisions[1].revisionNo).toBe(1);
    expect(revisions[1].predecessorRevisionId).toBe("rev-0");
  });
});

describe("PostgresSqlDatabase.transaction", () => {
  it("rolls back in-transaction failures without attempting COMMIT", async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql === "BEGIN" || sql === "ROLLBACK") return { rows: [] };
      throw new Error("unexpected");
    });
    const client = { query, release: vi.fn() };
    const database = new PostgresSqlDatabase({
      connect: async () => client,
    } as never);
    await expect(
      database.transaction(async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(query.mock.calls.map((call) => call[0])).toEqual([
      "BEGIN",
      "ROLLBACK",
    ]);
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it("does not ROLLBACK after COMMIT throws and reports unknown outcome", async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql === "COMMIT") throw new Error("ack lost");
      return { rows: [] };
    });
    const client = { query, release: vi.fn() };
    const database = new PostgresSqlDatabase({
      connect: async () => client,
    } as never);
    await expect(database.transaction(async () => "ok")).rejects.toBeInstanceOf(
      SqlTransactionCommitUnknownError,
    );
    expect(query.mock.calls.map((call) => call[0])).toEqual([
      "BEGIN",
      "COMMIT",
    ]);
    expect(client.release).toHaveBeenCalledTimes(1);
  });
});
