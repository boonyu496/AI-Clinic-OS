import { createHash, randomUUID } from "node:crypto";
import { AppError } from "../errors.js";
import {
  prescriptionMedicationItemInputSchema,
  type PrescriptionDraft,
  type PrescriptionDraftInput,
  type PrescriptionMedicationItemInput,
} from "../domain/prescription-draft.js";
import type {
  FindPrescriptionDraftInput,
  PrescriptionDraftRepository,
  SavePrescriptionDraftInput,
} from "../ports/prescription-draft-repository.js";
import type {
  SqlExecutor,
  TransactionalSqlExecutor,
} from "./encounter-note-repository.js";

interface PrescriptionDraftRow {
  id: string;
  encounter_id: string;
  patient_id: string;
  status: "draft";
  version: number;
  author_id: string;
  items: unknown;
  content_hash: string;
  idempotency_key_hash: string;
  last_correlation_id: string;
  created_at: Date;
  updated_at: Date;
}

const RETURNING_COLUMNS = `
  id,
  encounter_id,
  patient_id,
  status,
  version,
  author_id,
  items,
  content_hash,
  idempotency_key_hash,
  last_correlation_id,
  created_at,
  updated_at`;

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function canonicalItems(
  items: readonly PrescriptionMedicationItemInput[],
): string {
  return JSON.stringify(items);
}

function contentHash(draft: PrescriptionDraftInput): string {
  return hash(canonicalItems(draft.items));
}

function idempotencyHash(input: SavePrescriptionDraftInput): string {
  return hash(
    [
      "prescription-draft",
      input.context.tenantId,
      input.context.clinicId,
      input.encounterId,
      input.idempotencyKey,
    ].join(":"),
  );
}

function readAuditHash(input: FindPrescriptionDraftInput): string {
  return hash(
    [
      "prescription-draft-view",
      input.context.tenantId,
      input.context.clinicId,
      input.encounterId,
      input.actorId,
      input.correlationId,
    ].join(":"),
  );
}

function toItems(value: unknown): PrescriptionMedicationItemInput[] {
  const parsed = typeof value === "string" ? JSON.parse(value) : value;
  return prescriptionMedicationItemInputSchema.array().parse(parsed);
}

function toDraft(row: PrescriptionDraftRow): PrescriptionDraft {
  return {
    id: row.id,
    encounterId: row.encounter_id,
    patientId: row.patient_id,
    status: "draft",
    version: row.version,
    authorId: row.author_id,
    items: toItems(row.items),
    updatedAt: row.updated_at.toISOString(),
  };
}

/**
 * Persists only scoped working-layer prescription drafts. It never writes an authoritative
 * FHIR MedicationRequest or creates pharmacy, inventory, billing, signature, or dispense state.
 */
export class PostgresPrescriptionDraftRepository implements PrescriptionDraftRepository {
  constructor(private readonly database: TransactionalSqlExecutor) {}

  async findDraft(
    input: FindPrescriptionDraftInput,
  ): Promise<PrescriptionDraft | undefined> {
    return this.database.transaction(async (transaction) => {
      const result = await transaction.query<PrescriptionDraftRow>(
        `SELECT ${RETURNING_COLUMNS}
         FROM prescription_draft
         WHERE tenant_id = $1
           AND clinic_id = $2
           AND encounter_id = $3
           AND patient_id = $4`,
        [
          input.context.tenantId,
          input.context.clinicId,
          input.encounterId,
          input.patientId,
        ],
      );
      const row = result.rows[0];
      if (!row) return undefined;

      await transaction.query(
        `INSERT INTO prescription_draft_audit_event (
          id, tenant_id, clinic_id, event_type, actor_id, encounter_id,
          prescription_draft_id, draft_version, correlation_id,
          idempotency_key_hash, content_hash
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          randomUUID(),
          input.context.tenantId,
          input.context.clinicId,
          "PRESCRIPTION_DRAFT_VIEWED",
          input.actorId,
          input.encounterId,
          row.id,
          row.version,
          input.correlationId,
          readAuditHash(input),
          row.content_hash,
        ],
      );

      return toDraft(row);
    });
  }

  async saveDraft(
    input: SavePrescriptionDraftInput,
  ): Promise<PrescriptionDraft> {
    const requestedContentHash = contentHash(input.draft);
    const requestedIdempotencyHash = idempotencyHash(input);

    return this.database.transaction(async (transaction) => {
      const replay = await transaction.query<PrescriptionDraftRow>(
        `SELECT ${RETURNING_COLUMNS}
         FROM prescription_draft
         WHERE tenant_id = $1
           AND clinic_id = $2
           AND idempotency_key_hash = $3
         FOR UPDATE`,
        [
          input.context.tenantId,
          input.context.clinicId,
          requestedIdempotencyHash,
        ],
      );
      const replayRow = replay.rows[0];
      if (replayRow) {
        if (replayRow.content_hash !== requestedContentHash) {
          throw new AppError(
            409,
            "PRESCRIPTION_DRAFT_IDEMPOTENCY_KEY_REUSED",
            "同一幂等键不能用于不同处方草稿内容。",
            false,
          );
        }
        return toDraft(replayRow);
      }

      const existing = await transaction.query<PrescriptionDraftRow>(
        `SELECT ${RETURNING_COLUMNS}
         FROM prescription_draft
         WHERE tenant_id = $1
           AND clinic_id = $2
           AND encounter_id = $3
           AND patient_id = $4
         FOR UPDATE`,
        [
          input.context.tenantId,
          input.context.clinicId,
          input.encounterId,
          input.patientId,
        ],
      );
      const existingRow = existing.rows[0];
      const saved = existingRow
        ? await this.updateDraft(
            transaction,
            input,
            existingRow,
            requestedContentHash,
            requestedIdempotencyHash,
          )
        : await this.createDraft(
            transaction,
            input,
            requestedContentHash,
            requestedIdempotencyHash,
          );

      await transaction.query(
        `INSERT INTO prescription_draft_audit_event (
          id, tenant_id, clinic_id, event_type, actor_id, encounter_id,
          prescription_draft_id, draft_version, correlation_id,
          idempotency_key_hash, content_hash
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          randomUUID(),
          input.context.tenantId,
          input.context.clinicId,
          "PRESCRIPTION_DRAFT_SAVED",
          input.authorId,
          input.encounterId,
          saved.id,
          saved.version,
          input.correlationId,
          requestedIdempotencyHash,
          requestedContentHash,
        ],
      );

      return saved;
    });
  }

  private async createDraft(
    transaction: SqlExecutor,
    input: SavePrescriptionDraftInput,
    requestedContentHash: string,
    requestedIdempotencyHash: string,
  ): Promise<PrescriptionDraft> {
    if (input.draft.expectedVersion !== undefined) {
      throw new AppError(
        409,
        "PRESCRIPTION_DRAFT_VERSION_CONFLICT",
        "首次保存处方草稿时不得携带既有版本号。",
        false,
      );
    }

    const result = await transaction.query<PrescriptionDraftRow>(
      `INSERT INTO prescription_draft (
        id, tenant_id, clinic_id, encounter_id, patient_id, status, version,
        author_id, items, content_hash, idempotency_key_hash, last_correlation_id
      ) VALUES ($1, $2, $3, $4, $5, 'draft', 1, $6, $7::jsonb, $8, $9, $10)
      RETURNING ${RETURNING_COLUMNS}`,
      [
        randomUUID(),
        input.context.tenantId,
        input.context.clinicId,
        input.encounterId,
        input.patientId,
        input.authorId,
        canonicalItems(input.draft.items),
        requestedContentHash,
        requestedIdempotencyHash,
        input.correlationId,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error("Prescription draft insert returned no row");
    return toDraft(row);
  }

  private async updateDraft(
    transaction: SqlExecutor,
    input: SavePrescriptionDraftInput,
    existing: PrescriptionDraftRow,
    requestedContentHash: string,
    requestedIdempotencyHash: string,
  ): Promise<PrescriptionDraft> {
    if (input.draft.expectedVersion === undefined) {
      throw new AppError(
        409,
        "PRESCRIPTION_DRAFT_VERSION_REQUIRED",
        "更新已有处方草稿时必须携带当前版本号。",
        false,
      );
    }
    if (input.draft.expectedVersion !== existing.version) {
      throw new AppError(
        409,
        "PRESCRIPTION_DRAFT_VERSION_CONFLICT",
        "处方草稿已被更新，请恢复最新版本后再保存。",
        false,
      );
    }

    const result = await transaction.query<PrescriptionDraftRow>(
      `UPDATE prescription_draft
       SET version = version + 1,
           author_id = $1,
           items = $2::jsonb,
           content_hash = $3,
           idempotency_key_hash = $4,
           last_correlation_id = $5,
           updated_at = CURRENT_TIMESTAMP
       WHERE tenant_id = $6
         AND clinic_id = $7
         AND encounter_id = $8
         AND patient_id = $9
         AND version = $10
       RETURNING ${RETURNING_COLUMNS}`,
      [
        input.authorId,
        canonicalItems(input.draft.items),
        requestedContentHash,
        requestedIdempotencyHash,
        input.correlationId,
        input.context.tenantId,
        input.context.clinicId,
        input.encounterId,
        input.patientId,
        input.draft.expectedVersion,
      ],
    );
    const row = result.rows[0];
    if (!row) {
      throw new AppError(
        409,
        "PRESCRIPTION_DRAFT_VERSION_CONFLICT",
        "处方草稿已被更新，请恢复最新版本后再保存。",
        false,
      );
    }
    return toDraft(row);
  }
}
