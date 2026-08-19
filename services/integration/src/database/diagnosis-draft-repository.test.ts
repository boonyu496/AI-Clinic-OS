import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { AppError } from "../errors.js";
import type { SaveDiagnosisDraftInput } from "../ports/diagnosis-draft-repository.js";
import { PostgresDiagnosisDraftRepository } from "./diagnosis-draft-repository.js";
import type {
  SqlExecutor,
  TransactionalSqlExecutor,
} from "./encounter-note-repository.js";

const input: SaveDiagnosisDraftInput = {
  context: { tenantId: "tenant-a", clinicId: "clinic-a" },
  encounterId: "encounter-1",
  patientId: "patient-1",
  authorId: "clinician-1",
  idempotencyKey: "diagnosis-key-1",
  correlationId: "diagnosis-correlation-1",
  draft: { display: "急性上呼吸道感染" },
};

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: "650e8400-e29b-41d4-a716-446655440001",
    encounter_id: "encounter-1",
    patient_id: "patient-1",
    status: "draft",
    version: 1,
    author_id: "clinician-1",
    display: "急性上呼吸道感染",
    code: null,
    coding_system: null,
    comment: null,
    content_hash: hash(
      JSON.stringify({
        display: "急性上呼吸道感染",
        code: null,
        codingSystem: null,
        comment: null,
      }),
    ),
    idempotency_key_hash: hash("diagnosis-idempotency"),
    last_correlation_id: "diagnosis-correlation-1",
    created_at: new Date("2026-08-19T00:00:00.000Z"),
    updated_at: new Date("2026-08-19T00:00:00.000Z"),
    ...overrides,
  };
}

function database(
  responses: Array<{ rows: unknown[] }>,
): TransactionalSqlExecutor & { query: ReturnType<typeof vi.fn> } {
  const query = vi.fn(async () => {
    const next = responses.shift();
    if (!next) throw new Error("Unexpected SQL query");
    return next;
  });
  return {
    query,
    transaction: async (work) => work({ query } as SqlExecutor),
  };
}

describe("PostgresDiagnosisDraftRepository", () => {
  it("reads only the exact tenant, clinic, encounter, and derived patient scope while auditing without draft text", async () => {
    const db = database([{ rows: [row()] }, { rows: [] }]);
    const repository = new PostgresDiagnosisDraftRepository(db);

    const draft = await repository.findDraft({
      context: input.context,
      encounterId: input.encounterId,
      patientId: input.patientId,
      actorId: "clinician-reader",
      correlationId: "diagnosis-read-1",
    });

    expect(draft).toMatchObject({
      status: "draft",
      display: "急性上呼吸道感染",
      version: 1,
    });
    const selectSql = db.query.mock.calls[0]?.[0] as string;
    expect(selectSql).toContain("tenant_id = $1");
    expect(selectSql).toContain("clinic_id = $2");
    expect(selectSql).toContain("encounter_id = $3");
    expect(selectSql).toContain("patient_id = $4");
    expect(db.query.mock.calls[0]?.[1]).toEqual([
      "tenant-a",
      "clinic-a",
      "encounter-1",
      "patient-1",
    ]);
    const auditSql = db.query.mock.calls[1]?.[0] as string;
    const auditValues = db.query.mock.calls[1]?.[1] as unknown[];
    expect(auditSql).toContain("diagnosis_draft_audit_event");
    expect(auditValues).not.toContain("急性上呼吸道感染");
  });

  it("creates a scoped draft at version one and records only content hash in audit", async () => {
    const savedRow = row({
      code: "J06.9",
      coding_system: "https://example.org/icd",
      comment: "synthetic note",
      content_hash: hash(
        JSON.stringify({
          display: "急性上呼吸道感染",
          code: "J06.9",
          codingSystem: "https://example.org/icd",
          comment: "synthetic note",
        }),
      ),
    });
    const db = database([
      { rows: [] },
      { rows: [] },
      { rows: [savedRow] },
      { rows: [] },
    ]);
    const repository = new PostgresDiagnosisDraftRepository(db);

    const saved = await repository.saveDraft({
      ...input,
      draft: {
        display: "急性上呼吸道感染",
        code: "J06.9",
        codingSystem: "https://example.org/icd",
        comment: "synthetic note",
      },
    });

    expect(saved).toMatchObject({ status: "draft", version: 1, code: "J06.9" });
    const insertSql = db.query.mock.calls[2]?.[0] as string;
    const insertValues = db.query.mock.calls[2]?.[1] as unknown[];
    expect(insertSql).toContain("INSERT INTO diagnosis_draft");
    expect(insertValues).toContain("tenant-a");
    expect(insertValues).toContain("patient-1");
    const auditValues = db.query.mock.calls[3]?.[1] as unknown[];
    expect(auditValues).not.toContain("急性上呼吸道感染");
    expect(auditValues).not.toContain("synthetic note");
    expect(auditValues).toContain(savedRow.content_hash);
  });

  it("requires the exact current version and rejects stale updates", async () => {
    const existing = row({ version: 2 });
    const missingVersion = new PostgresDiagnosisDraftRepository(
      database([{ rows: [] }, { rows: [existing] }]),
    );
    await expect(
      missingVersion.saveDraft(input),
    ).rejects.toMatchObject<AppError>({
      code: "DIAGNOSIS_DRAFT_VERSION_REQUIRED",
      statusCode: 409,
    });

    const staleVersion = new PostgresDiagnosisDraftRepository(
      database([{ rows: [] }, { rows: [existing] }]),
    );
    await expect(
      staleVersion.saveDraft({
        ...input,
        draft: { display: "新的诊断", expectedVersion: 1 },
      }),
    ).rejects.toMatchObject<AppError>({
      code: "DIAGNOSIS_DRAFT_VERSION_CONFLICT",
      statusCode: 409,
    });
  });

  it("updates with the matching version, increments it, and retains patient scope in SQL", async () => {
    const existing = row({ version: 1 });
    const updated = row({ version: 2, display: "新的诊断" });
    const db = database([
      { rows: [] },
      { rows: [existing] },
      { rows: [updated] },
      { rows: [] },
    ]);
    const repository = new PostgresDiagnosisDraftRepository(db);

    const saved = await repository.saveDraft({
      ...input,
      draft: { display: "新的诊断", expectedVersion: 1 },
    });

    expect(saved).toMatchObject({
      display: "新的诊断",
      version: 2,
      status: "draft",
    });
    const updateSql = db.query.mock.calls[2]?.[0] as string;
    expect(updateSql).toContain("version = version + 1");
    expect(updateSql).toContain("patient_id = $12");
    expect(db.query.mock.calls[2]?.[1]).toContain("patient-1");
  });

  it("does not allow an idempotency key replay to change clinical draft content", async () => {
    const replay = row({
      content_hash: hash(
        JSON.stringify({
          display: "旧诊断",
          code: null,
          codingSystem: null,
          comment: null,
        }),
      ),
    });
    const repository = new PostgresDiagnosisDraftRepository(
      database([{ rows: [replay] }]),
    );

    await expect(repository.saveDraft(input)).rejects.toMatchObject<AppError>({
      code: "DIAGNOSIS_DRAFT_IDEMPOTENCY_KEY_REUSED",
      statusCode: 409,
    });
  });
});
