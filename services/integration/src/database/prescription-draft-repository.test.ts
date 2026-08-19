import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { AppError } from "../errors.js";
import type { SavePrescriptionDraftInput } from "../ports/prescription-draft-repository.js";
import type {
  SqlExecutor,
  TransactionalSqlExecutor,
} from "./encounter-note-repository.js";
import { PostgresPrescriptionDraftRepository } from "./prescription-draft-repository.js";

const items = [
  {
    id: "item-1",
    medicationName: "合成药品 A",
    dose: 1,
    doseUnit: "tablet",
    frequency: "TWICE_DAILY",
    quantity: 10,
    instructions: "synthetic instruction",
  },
];

const input: SavePrescriptionDraftInput = {
  context: { tenantId: "tenant-a", clinicId: "clinic-a" },
  encounterId: "encounter-1",
  patientId: "patient-1",
  authorId: "clinician-1",
  idempotencyKey: "prescription-key-1",
  correlationId: "prescription-correlation-1",
  draft: { items },
};

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: "650e8400-e29b-41d4-a716-446655440005",
    encounter_id: "encounter-1",
    patient_id: "patient-1",
    status: "draft",
    version: 1,
    author_id: "clinician-1",
    items,
    content_hash: hash(JSON.stringify(items)),
    idempotency_key_hash: hash("prescription-idempotency"),
    last_correlation_id: "prescription-correlation-1",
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

describe("PostgresPrescriptionDraftRepository", () => {
  it("reads only exact tenant, clinic, encounter, and derived patient scope while audit omits prescription body", async () => {
    const db = database([{ rows: [row()] }, { rows: [] }]);
    const repository = new PostgresPrescriptionDraftRepository(db);

    const draft = await repository.findDraft({
      context: input.context,
      encounterId: input.encounterId,
      patientId: input.patientId,
      actorId: "clinician-reader",
      correlationId: "prescription-read-1",
    });

    expect(draft).toMatchObject({ status: "draft", items, version: 1 });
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
    const auditValues = db.query.mock.calls[1]?.[1] as unknown[];
    expect(auditValues).not.toContain("synthetic instruction");
    expect(auditValues).not.toContain("合成药品 A");
    expect(auditValues).toContain(row().content_hash);
  });

  it("creates version one and records only content hash in audit", async () => {
    const savedRow = row();
    const db = database([
      { rows: [] },
      { rows: [] },
      { rows: [savedRow] },
      { rows: [] },
    ]);
    const repository = new PostgresPrescriptionDraftRepository(db);

    const saved = await repository.saveDraft(input);

    expect(saved).toMatchObject({ status: "draft", version: 1, items });
    const insertSql = db.query.mock.calls[2]?.[0] as string;
    const insertValues = db.query.mock.calls[2]?.[1] as unknown[];
    expect(insertSql).toContain("INSERT INTO prescription_draft");
    expect(insertValues).toContain("patient-1");
    const auditValues = db.query.mock.calls[3]?.[1] as unknown[];
    expect(auditValues).not.toContain("synthetic instruction");
    expect(auditValues).not.toContain("合成药品 A");
  });

  it("rejects missing and stale expected versions rather than overwriting", async () => {
    const existing = row({ version: 2 });
    const missingVersion = new PostgresPrescriptionDraftRepository(
      database([{ rows: [] }, { rows: [existing] }]),
    );
    await expect(
      missingVersion.saveDraft(input),
    ).rejects.toMatchObject<AppError>({
      code: "PRESCRIPTION_DRAFT_VERSION_REQUIRED",
      statusCode: 409,
    });

    const staleVersion = new PostgresPrescriptionDraftRepository(
      database([{ rows: [] }, { rows: [existing] }]),
    );
    await expect(
      staleVersion.saveDraft({
        ...input,
        draft: { items, expectedVersion: 1 },
      }),
    ).rejects.toMatchObject<AppError>({
      code: "PRESCRIPTION_DRAFT_VERSION_CONFLICT",
      statusCode: 409,
    });
  });

  it("updates with the matching version and retains patient scope", async () => {
    const existing = row({ version: 1 });
    const updated = row({ version: 2 });
    const db = database([
      { rows: [] },
      { rows: [existing] },
      { rows: [updated] },
      { rows: [] },
    ]);
    const repository = new PostgresPrescriptionDraftRepository(db);

    const saved = await repository.saveDraft({
      ...input,
      draft: { items, expectedVersion: 1 },
    });

    expect(saved.version).toBe(2);
    const updateSql = db.query.mock.calls[2]?.[0] as string;
    expect(updateSql).toContain("version = version + 1");
    expect(updateSql).toContain("patient_id = $9");
    expect(db.query.mock.calls[2]?.[1]).toContain("patient-1");
  });

  it("does not allow an idempotency replay to change prescription draft content", async () => {
    const replay = row({ content_hash: hash(JSON.stringify([])) });
    const repository = new PostgresPrescriptionDraftRepository(
      database([{ rows: [replay] }]),
    );

    await expect(repository.saveDraft(input)).rejects.toMatchObject<AppError>({
      code: "PRESCRIPTION_DRAFT_IDEMPOTENCY_KEY_REUSED",
      statusCode: 409,
    });
  });
});
