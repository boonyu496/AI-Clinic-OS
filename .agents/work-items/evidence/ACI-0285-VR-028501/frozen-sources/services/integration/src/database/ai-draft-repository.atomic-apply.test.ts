import { describe, expect, it, vi } from "vitest";
import type { AppError } from "../errors.js";
import { PostgresAiDraftRepository } from "./ai-draft-repository.js";

const now = new Date("2026-08-21T00:00:00.000Z");
const context = { tenantId: "tenant-synthetic", clinicId: "clinic-synthetic" };

const input = {
  context,
  encounterId: "encounter-synthetic",
  patientId: "patient-synthetic",
  aiDraftId: "draft-synthetic",
  actorId: "doctor-synthetic",
  expectedDraftVersion: 1,
  idempotencyKey: "apply-idempotency-key",
  correlationId: "correlation-atomic-apply",
  note: { subjective: "Doctor-confirmed synthetic narrative." },
};

function aiDraftRow() {
  return {
    id: "draft-synthetic",
    ai_run_id: "run-synthetic",
    tenant_id: context.tenantId,
    clinic_id: context.clinicId,
    patient_id: input.patientId,
    encounter_id: input.encounterId,
    doctor_id: input.actorId,
    version: 1,
    schema_version: "ai-note-draft-v1" as const,
    candidate_json: {
      schemaVersion: "ai-note-draft-v1" as const,
      subjective: "Synthetic cough narrative.",
      objective: null,
      limitations: ["Synthetic-only validation."],
    },
    candidate_hash: "candidate-hash",
    source: "DEEPSEEK" as const,
    created_at: now,
    review_action: "MODIFIED" as const,
    reviewed_at: now,
  };
}

function reviewEventRow() {
  return {
    id: "application-event-synthetic",
    ai_draft_id: input.aiDraftId,
    tenant_id: context.tenantId,
    clinic_id: context.clinicId,
    patient_id: input.patientId,
    encounter_id: input.encounterId,
    actor_id: input.actorId,
    actor_role: "DOCTOR" as const,
    action: "APPLIED_TO_NOTE_DRAFT" as const,
    reason_code: null,
    before_hash: "candidate-hash",
    after_hash: null,
    resulting_note_id: "note-synthetic",
    resulting_note_version: 1,
    resulting_note_hash: "note-hash",
    correlation_id: input.correlationId,
    created_at: now,
  };
}

function noteDraft() {
  return {
    id: "note-synthetic",
    encounterId: input.encounterId,
    patientId: input.patientId,
    status: "draft" as const,
    reviewState: "not_submitted" as const,
    formalState: "blocked" as const,
    version: 1,
    authorId: input.actorId,
    provenance: {
      sourceType: "manual" as const,
      authorId: input.actorId,
      contentHash: "note-hash",
      updatedAt: now.toISOString(),
    },
    subjective: input.note.subjective,
    updatedAt: now.toISOString(),
  };
}

function createFixture(
  options: {
    failNoteSave?: boolean;
    failAuditWrite?: boolean;
    alreadyApplied?: boolean;
  } = {},
) {
  const trace: string[] = [];
  let commits = 0;
  let rollbacks = 0;
  const transaction = {
    query: vi.fn(async (text: string) => {
      if (text.includes("FROM ai_draft d")) {
        trace.push("lock-ai-draft");
        return { rows: [aiDraftRow()] };
      }
      if (text.includes("action = 'APPLIED_TO_NOTE_DRAFT'")) {
        trace.push("check-duplicate");
        return {
          rows: options.alreadyApplied ? [{ id: "existing-application" }] : [],
        };
      }
      if (text.includes("INSERT INTO ai_review_event")) {
        trace.push("insert-application-event");
        return { rows: [reviewEventRow()] };
      }
      if (text.includes("INSERT INTO ai_audit_event")) {
        trace.push("insert-ai-audit");
        if (options.failAuditWrite)
          throw new Error("synthetic audit write failure");
        return { rows: [] };
      }
      throw new Error(`Unexpected SQL in atomic apply test: ${text}`);
    }),
  };
  const database = {
    query: vi.fn(),
    transaction: vi.fn(
      async (work: (tx: typeof transaction) => Promise<unknown>) => {
        try {
          const result = await work(transaction);
          commits += 1;
          return result;
        } catch (error) {
          rollbacks += 1;
          throw error;
        }
      },
    ),
  };
  const noteRepository = {
    saveDraftInTransaction: vi.fn(async (receivedTransaction: unknown) => {
      trace.push("save-note-draft");
      expect(receivedTransaction).toBe(transaction);
      if (options.failNoteSave) throw new Error("synthetic note save failure");
      return noteDraft();
    }),
  };
  const repository = new PostgresAiDraftRepository(
    database as never,
    noteRepository as never,
  );
  return {
    repository,
    database,
    noteRepository,
    trace,
    commitCount: () => commits,
    rollbackCount: () => rollbacks,
  };
}

describe("PostgresAiDraftRepository atomic apply", () => {
  it("commits Note Draft, application event and AI audit together on the successful path", async () => {
    const fixture = createFixture();

    const result =
      await fixture.repository.applyReviewedAiDraftToNoteDraft(input);

    expect(result.note.id).toBe("note-synthetic");
    expect(result.application.action).toBe("APPLIED_TO_NOTE_DRAFT");
    expect(fixture.database.transaction).toHaveBeenCalledOnce();
    expect(
      fixture.noteRepository.saveDraftInTransaction,
    ).toHaveBeenCalledOnce();
    expect(fixture.trace).toEqual([
      "lock-ai-draft",
      "check-duplicate",
      "save-note-draft",
      "insert-application-event",
      "insert-ai-audit",
    ]);
    expect(fixture.commitCount()).toBe(1);
    expect(fixture.rollbackCount()).toBe(0);
  });

  it("rolls back the entire Apply when Note Draft persistence fails", async () => {
    const fixture = createFixture({ failNoteSave: true });

    await expect(
      fixture.repository.applyReviewedAiDraftToNoteDraft(input),
    ).rejects.toThrow("synthetic note save failure");

    expect(fixture.database.transaction).toHaveBeenCalledOnce();
    expect(fixture.trace).toEqual([
      "lock-ai-draft",
      "check-duplicate",
      "save-note-draft",
    ]);
    expect(fixture.commitCount()).toBe(0);
    expect(fixture.rollbackCount()).toBe(1);
  });

  it("rolls back Note Draft and application event when the AI audit write fails", async () => {
    const fixture = createFixture({ failAuditWrite: true });

    await expect(
      fixture.repository.applyReviewedAiDraftToNoteDraft(input),
    ).rejects.toThrow("synthetic audit write failure");

    expect(fixture.database.transaction).toHaveBeenCalledOnce();
    expect(fixture.trace).toEqual([
      "lock-ai-draft",
      "check-duplicate",
      "save-note-draft",
      "insert-application-event",
      "insert-ai-audit",
    ]);
    expect(fixture.commitCount()).toBe(0);
    expect(fixture.rollbackCount()).toBe(1);
  });

  it("rejects a duplicate Apply before any Note Draft or audit write", async () => {
    const fixture = createFixture({ alreadyApplied: true });

    await expect(
      fixture.repository.applyReviewedAiDraftToNoteDraft(input),
    ).rejects.toMatchObject({
      code: "AI_DRAFT_ALREADY_APPLIED",
    } satisfies Partial<AppError>);

    expect(
      fixture.noteRepository.saveDraftInTransaction,
    ).not.toHaveBeenCalled();
    expect(fixture.trace).toEqual(["lock-ai-draft", "check-duplicate"]);
    expect(fixture.commitCount()).toBe(0);
    expect(fixture.rollbackCount()).toBe(1);
  });
});
