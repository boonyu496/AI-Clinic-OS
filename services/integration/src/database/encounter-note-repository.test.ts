import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { AppError } from "../errors.js";
import type { SaveEncounterNoteDraftInput } from "../ports/encounter-note-repository.js";
import {
  PostgresEncounterNoteRepository,
  PostgresSqlDatabase,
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

describe("PostgresSqlDatabase", () => {
  it("consumes idle pool connection errors without exposing database details", () => {
    const on = vi.fn();
    const database = new PostgresSqlDatabase({ on } as never);
    const diagnostic = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(database).toBeDefined();
    expect(on).toHaveBeenCalledWith("error", expect.any(Function));
    const listener = on.mock.calls[0]?.[1] as () => void;
    expect(() => listener()).not.toThrow();
    expect(diagnostic).toHaveBeenCalledWith(
      expect.stringContaining("DATABASE_POOL_CONNECTION_LOST"),
    );
    diagnostic.mockRestore();
  });
});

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
});
