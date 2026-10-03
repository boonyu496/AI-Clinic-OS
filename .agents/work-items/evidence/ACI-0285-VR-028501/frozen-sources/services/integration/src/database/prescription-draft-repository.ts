import { createHash, randomUUID } from "node:crypto";
import type {
  BoundSafetyEvaluation,
  PrescriptionCopiedFrom,
  PrescriptionDraft,
  PrescriptionLineInput,
  PrescriptionDraftStatus,
  PrescriptionSourceType,
} from "../domain/prescription.js";
import type { SafetyFactSnapshot } from "../domain/safety-fact-snapshot.js";
import {
  evaluatePrescriptionSignGate,
  prescriptionContentHash,
  prescriptionDraftInputSchema,
  prescriptionUiCopy,
} from "../domain/prescription.js";
import { AppError } from "../errors.js";
import type {
  BindPrescriptionSafetyInput,
  DeclinePrescriptionDraftInput,
  FindPrescriptionDraftInput,
  PrescriptionDraftRepository,
  ReservePrescriptionSignInput,
  SavePrescriptionDraftInput,
  SignPrescriptionDraftInput,
} from "../ports/prescription-draft-repository.js";
import type {
  SqlExecutor,
  TransactionalSqlExecutor,
} from "./encounter-note-repository.js";

interface PrescriptionDraftRow {
  id: string;
  encounter_id: string;
  patient_id: string;
  status: PrescriptionDraftStatus;
  version: number;
  author_id: string;
  lines_json: PrescriptionLineInput[] | string;
  content_hash: string;
  source_type: PrescriptionSourceType;
  original_ai_snapshot_hash: string | null;
  copied_from_json: PrescriptionCopiedFrom | string | null;
  safety_overall_outcome: BoundSafetyEvaluation["overallOutcome"] | null;
  safety_content_hash: string | null;
  safety_result_hash: string | null;
  safety_rule_pack_id: string | null;
  safety_rule_pack_version: string | null;
  safety_rule_pack_content_hash: string | null;
  safety_evaluated_at: Date | string | null;
  safety_snapshot_hash: string | null;
  safety_snapshot_json: SafetyFactSnapshot | string | null;
  signed_at: Date | string | null;
  signed_by: string | null;
  sign_acknowledgment_code: string | null;
  sign_acknowledgment_text: string | null;
  medication_request_ids: string[] | string | null;
  sign_intent_key_hash: string | null;
  sign_intent_payload_hash: string | null;
  sign_intent_actor_id: string | null;
  idempotency_key_hash: string;
  decline_reason_code: PrescriptionDraft["declineReasonCode"] | null;
  decline_reason_detail: string | null;
  updated_at: Date | string;
}

const RETURNING_COLUMNS = `
  id, encounter_id, patient_id, status, version, author_id, lines_json,
  content_hash, source_type, original_ai_snapshot_hash, copied_from_json, safety_overall_outcome,
  safety_content_hash, safety_result_hash, safety_rule_pack_id,
  safety_rule_pack_version, safety_rule_pack_content_hash, safety_evaluated_at,
  safety_snapshot_hash, safety_snapshot_json,
  signed_at, signed_by, sign_acknowledgment_code, sign_acknowledgment_text,
  medication_request_ids, decline_reason_code,
  decline_reason_detail, idempotency_key_hash, sign_intent_key_hash,
  sign_intent_payload_hash, sign_intent_actor_id, updated_at`;

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function signIntentPayloadHash(
  row: PrescriptionDraftRow,
  input: {
    context: SavePrescriptionDraftInput["context"];
    actorId: string;
    sign: SignPrescriptionDraftInput["sign"];
  },
): string {
  return hash(
    JSON.stringify([
      input.context.tenantId,
      input.context.clinicId,
      row.encounter_id,
      row.patient_id,
      input.actorId,
      row.version,
      row.content_hash,
      row.safety_result_hash,
      row.safety_snapshot_hash,
      input.sign.acknowledgmentCode ?? null,
      input.sign.acknowledgmentText ?? null,
    ]),
  );
}

function assertNoPendingSign(row: PrescriptionDraftRow): void {
  if (row.sign_intent_key_hash) {
    throw new AppError(
      409,
      "PRESCRIPTION_SIGN_IN_PROGRESS",
      "正式处方签署尚未对账完成，请使用原操作键恢复。",
      false,
    );
  }
}

function asIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

function parseJson<T>(value: T | string): T {
  return typeof value === "string" ? (JSON.parse(value) as T) : value;
}

function boundSafetyFromRow(
  row: PrescriptionDraftRow,
): BoundSafetyEvaluation | undefined {
  if (
    !row.safety_overall_outcome ||
    !row.safety_content_hash ||
    !row.safety_result_hash ||
    !row.safety_rule_pack_id ||
    !row.safety_rule_pack_version ||
    !row.safety_rule_pack_content_hash ||
    !row.safety_evaluated_at
  ) {
    return undefined;
  }
  return {
    overallOutcome: row.safety_overall_outcome,
    contentHash: row.safety_content_hash,
    resultHash: row.safety_result_hash,
    rulePackId: row.safety_rule_pack_id,
    rulePackVersion: row.safety_rule_pack_version,
    rulePackContentHash: row.safety_rule_pack_content_hash,
    evaluatedAt: asIso(row.safety_evaluated_at),
    ...(row.safety_snapshot_hash
      ? { snapshotHash: row.safety_snapshot_hash }
      : {}),
    ...(row.safety_snapshot_json
      ? { snapshot: parseJson<SafetyFactSnapshot>(row.safety_snapshot_json) }
      : {}),
  };
}

function toDraft(row: PrescriptionDraftRow): PrescriptionDraft {
  const lines = parseJson<PrescriptionLineInput[]>(row.lines_json);
  const boundSafety = boundSafetyFromRow(row);
  const medicationRequestIds = row.medication_request_ids
    ? parseJson<string[]>(row.medication_request_ids)
    : undefined;
  return {
    id: row.id,
    encounterId: row.encounter_id,
    patientId: row.patient_id,
    status: row.status,
    version: row.version,
    authorId: row.author_id,
    lines,
    provenance: {
      sourceType: row.source_type,
      authorId: row.author_id,
      contentHash: row.content_hash,
      updatedAt: asIso(row.updated_at),
      ...(row.original_ai_snapshot_hash
        ? { originalAiSnapshotHash: row.original_ai_snapshot_hash }
        : {}),
      ...(row.copied_from_json
        ? {
            copiedFrom: parseJson<PrescriptionCopiedFrom>(row.copied_from_json),
          }
        : {}),
    },
    ...(boundSafety ? { boundSafety } : {}),
    ...(row.signed_at ? { signedAt: asIso(row.signed_at) } : {}),
    ...(row.signed_by ? { signedBy: row.signed_by } : {}),
    ...(medicationRequestIds ? { medicationRequestIds } : {}),
    ...(row.decline_reason_code
      ? { declineReasonCode: row.decline_reason_code }
      : {}),
    ...(row.decline_reason_detail
      ? { declineReasonDetail: row.decline_reason_detail }
      : {}),
    uiCopy: prescriptionUiCopy,
    signGate: evaluatePrescriptionSignGate({
      status: row.status,
      contentHash: row.content_hash,
      lines,
      ...(boundSafety ? { boundSafety } : {}),
    }),
    updatedAt: asIso(row.updated_at),
  };
}

function assertEditable(status: PrescriptionDraftStatus): void {
  if (status === "SIGNED") {
    throw new AppError(
      409,
      "PRESCRIPTION_ALREADY_SIGNED",
      "已签署处方不能通过草稿保存修改。",
      false,
    );
  }
}

export class PostgresPrescriptionDraftRepository implements PrescriptionDraftRepository {
  constructor(private readonly database: TransactionalSqlExecutor) {}

  async findDraft(
    input: FindPrescriptionDraftInput,
  ): Promise<PrescriptionDraft | undefined> {
    const result = await this.database.query<PrescriptionDraftRow>(
      `SELECT ${RETURNING_COLUMNS}
       FROM prescription_draft
       WHERE tenant_id = $1 AND clinic_id = $2 AND encounter_id = $3 AND patient_id = $4`,
      [
        input.context.tenantId,
        input.context.clinicId,
        input.encounterId,
        input.patientId,
      ],
    );
    return result.rows[0] ? toDraft(result.rows[0]) : undefined;
  }

  async saveDraft(
    input: SavePrescriptionDraftInput,
  ): Promise<PrescriptionDraft> {
    return this.database.transaction((tx) => this.saveDraftWith(tx, input));
  }

  async saveDraftWith(
    tx: SqlExecutor,
    input: SavePrescriptionDraftInput,
  ): Promise<PrescriptionDraft> {
    const draft = prescriptionDraftInputSchema.parse(input.draft);
    const contentHash = prescriptionContentHash(draft.lines);
    const idempotencyHash = hash(input.idempotencyKey);
    const sourceType = draft.sourceType;
    const status =
      sourceType === "AI_GENERATED" ? "DRAFT_AI_GENERATED" : "DRAFT";

    const existing = await tx.query<PrescriptionDraftRow>(
      `SELECT ${RETURNING_COLUMNS}
         FROM prescription_draft
         WHERE tenant_id = $1 AND clinic_id = $2 AND encounter_id = $3`,
      [input.context.tenantId, input.context.clinicId, input.encounterId],
    );
    const current = existing.rows[0];
    if (current) {
      assertEditable(current.status);
      assertNoPendingSign(current);
      if (
        draft.expectedVersion !== undefined &&
        draft.expectedVersion !== current.version
      ) {
        throw new AppError(
          409,
          "PRESCRIPTION_VERSION_CONFLICT",
          "处方草稿版本冲突，请刷新后重试。",
          false,
        );
      }
      const nextOriginalAiSnapshotHash =
        current.original_ai_snapshot_hash ??
        (sourceType === "AI_GENERATED" ? contentHash : null);
      const copiedFromSpecified = draft.copiedFrom !== undefined;
      const copiedFromJson = draft.copiedFrom
        ? JSON.stringify(draft.copiedFrom)
        : null;
      const casVersion = draft.expectedVersion ?? current.version;
      const updated = await tx.query<PrescriptionDraftRow>(
        `UPDATE prescription_draft
           SET patient_id = $4, status = $5, version = version + 1, author_id = $6,
               lines_json = $7::jsonb, content_hash = $8, source_type = $9,
               original_ai_snapshot_hash = $10, safety_overall_outcome = NULL,
               safety_content_hash = NULL, safety_result_hash = NULL,
               safety_rule_pack_id = NULL, safety_rule_pack_version = NULL,
               safety_rule_pack_content_hash = NULL, safety_evaluated_at = NULL,
               safety_snapshot_hash = NULL, safety_snapshot_json = NULL,
               decline_reason_code = NULL, decline_reason_detail = NULL,
               sign_acknowledgment_code = NULL, sign_acknowledgment_text = NULL,
               idempotency_key_hash = $11, last_correlation_id = $12,
               copied_from_json = CASE WHEN $14 THEN $13::jsonb ELSE copied_from_json END,
               updated_at = CURRENT_TIMESTAMP
           WHERE tenant_id = $1 AND clinic_id = $2 AND encounter_id = $3
             AND version = $15 AND sign_intent_key_hash IS NULL
           RETURNING ${RETURNING_COLUMNS}`,
        [
          input.context.tenantId,
          input.context.clinicId,
          input.encounterId,
          input.patientId,
          status,
          input.authorId,
          JSON.stringify(draft.lines),
          contentHash,
          sourceType,
          nextOriginalAiSnapshotHash,
          idempotencyHash,
          input.correlationId,
          copiedFromJson,
          copiedFromSpecified,
          casVersion,
        ],
      );
      if (!updated.rows[0]) {
        throw new AppError(
          409,
          "PRESCRIPTION_VERSION_CONFLICT",
          "处方草稿版本冲突，请刷新后重试。",
          false,
        );
      }
      return toDraft(updated.rows[0]);
    }

    const created = await tx.query<PrescriptionDraftRow>(
      `INSERT INTO prescription_draft (
           id, tenant_id, clinic_id, encounter_id, patient_id, status, version,
           author_id, lines_json, content_hash, source_type,
           original_ai_snapshot_hash, idempotency_key_hash, last_correlation_id,
           copied_from_json
         ) VALUES (
           $1, $2, $3, $4, $5, $6, 1, $7, $8::jsonb, $9, $10, $11, $12, $13, $14::jsonb
         )
         RETURNING ${RETURNING_COLUMNS}`,
      [
        randomUUID(),
        input.context.tenantId,
        input.context.clinicId,
        input.encounterId,
        input.patientId,
        status,
        input.authorId,
        JSON.stringify(draft.lines),
        contentHash,
        sourceType,
        sourceType === "AI_GENERATED" ? contentHash : null,
        idempotencyHash,
        input.correlationId,
        draft.copiedFrom ? JSON.stringify(draft.copiedFrom) : null,
      ],
    );
    return toDraft(created.rows[0]!);
  }

  async bindSafety(
    input: BindPrescriptionSafetyInput,
  ): Promise<PrescriptionDraft> {
    return this.database.transaction(async (tx) => {
      const existing = await this.requireDraft(tx, input);
      assertEditable(existing.status);
      assertNoPendingSign(existing);
      if (
        input.expectedVersion !== undefined &&
        input.expectedVersion !== existing.version
      ) {
        throw new AppError(
          409,
          "PRESCRIPTION_VERSION_CONFLICT",
          "处方草稿版本冲突，请刷新后重试。",
          false,
        );
      }
      if (input.boundSafety.contentHash !== existing.content_hash) {
        throw new AppError(
          409,
          "PRESCRIPTION_SAFETY_STALE",
          "安全检查必须针对当前草稿内容。",
          false,
        );
      }
      const updated = await tx.query<PrescriptionDraftRow>(
        `UPDATE prescription_draft
         SET safety_overall_outcome = $4, safety_content_hash = $5,
             safety_result_hash = $6, safety_rule_pack_id = $7,
             safety_rule_pack_version = $8, safety_rule_pack_content_hash = $9,
             safety_evaluated_at = $10::timestamptz,
             safety_snapshot_hash = $11, safety_snapshot_json = $12::jsonb,
             last_correlation_id = $13,
             updated_at = CURRENT_TIMESTAMP
         WHERE tenant_id = $1 AND clinic_id = $2 AND encounter_id = $3
           AND sign_intent_key_hash IS NULL
         RETURNING ${RETURNING_COLUMNS}`,
        [
          input.context.tenantId,
          input.context.clinicId,
          input.encounterId,
          input.boundSafety.overallOutcome,
          input.boundSafety.contentHash,
          input.boundSafety.resultHash,
          input.boundSafety.rulePackId,
          input.boundSafety.rulePackVersion,
          input.boundSafety.rulePackContentHash,
          input.boundSafety.evaluatedAt,
          input.boundSafety.snapshotHash ?? null,
          input.boundSafety.snapshot
            ? JSON.stringify(input.boundSafety.snapshot)
            : null,
          input.correlationId,
        ],
      );
      if (!updated.rows[0]) {
        throw new AppError(
          409,
          "PRESCRIPTION_SIGN_IN_PROGRESS",
          "正式处方签署尚未对账完成，请使用原操作键恢复。",
          false,
        );
      }
      return toDraft(updated.rows[0]);
    });
  }

  async signDraft(
    input: SignPrescriptionDraftInput,
  ): Promise<PrescriptionDraft> {
    return this.database.transaction(async (tx) => {
      const existing = await this.requireDraft(tx, input, true);
      const signKeyHash = hash(`prescription-sign:${input.idempotencyKey}`);
      if (existing.status === "SIGNED") {
        if (existing.idempotency_key_hash === signKeyHash) {
          if (
            existing.signed_by !== input.actorId ||
            existing.sign_acknowledgment_code !==
              (input.sign.acknowledgmentCode ?? null) ||
            existing.sign_acknowledgment_text !==
              (input.sign.acknowledgmentText ?? null)
          ) {
            throw new AppError(
              409,
              "IDEMPOTENCY_KEY_REUSED",
              "同一幂等键不能用于不同签方人或确认内容。",
              false,
            );
          }
          return toDraft(existing);
        }
        throw new AppError(
          409,
          "PRESCRIPTION_ALREADY_SIGNED",
          "该处方已签署。",
          false,
        );
      }
      const boundSafety = boundSafetyFromRow(existing);
      const gate = evaluatePrescriptionSignGate({
        status: existing.status,
        contentHash: existing.content_hash,
        lines: parseJson<PrescriptionLineInput[]>(existing.lines_json),
        ...(boundSafety ? { boundSafety } : {}),
        ...(input.sign.acknowledgmentCode
          ? { acknowledgmentCode: input.sign.acknowledgmentCode }
          : {}),
        ...(input.sign.acknowledgmentText
          ? { acknowledgmentText: input.sign.acknowledgmentText }
          : {}),
      });
      if (!gate.allowed) {
        throw new AppError(409, gate.code, gate.message, false);
      }
      if (
        input.sign.expectedVersion !== undefined &&
        input.sign.expectedVersion !== existing.version
      ) {
        throw new AppError(
          409,
          "PRESCRIPTION_VERSION_CONFLICT",
          "处方草稿版本冲突，请刷新后重试。",
          false,
        );
      }
      if (
        existing.sign_intent_key_hash !== signKeyHash ||
        existing.sign_intent_actor_id !== input.actorId ||
        existing.sign_intent_payload_hash !==
          signIntentPayloadHash(existing, input)
      ) {
        throw new AppError(
          409,
          "IDEMPOTENCY_KEY_REUSED",
          "签署请求与已预留的草稿、执行人或确认内容不一致。",
          false,
        );
      }
      const expectedCount = parseJson<PrescriptionLineInput[]>(
        existing.lines_json,
      ).length;
      if (
        input.medicationRequestIds.length !== expectedCount ||
        new Set(input.medicationRequestIds).size !== expectedCount ||
        input.medicationRequestIds.some((id) => !id)
      ) {
        throw new AppError(
          502,
          "PRESCRIPTION_FORMAL_SYNC_INCOMPLETE",
          "正式处方未逐行完整对账，草稿保持待签状态。",
          true,
        );
      }
      const updated = await tx.query<PrescriptionDraftRow>(
        `UPDATE prescription_draft
         SET status = 'SIGNED', signed_at = CURRENT_TIMESTAMP, signed_by = $4,
             medication_request_ids = $5::jsonb, sign_acknowledgment_code = $6,
             sign_acknowledgment_text = $7, idempotency_key_hash = $8,
             last_correlation_id = $9, updated_at = CURRENT_TIMESTAMP
         WHERE tenant_id = $1 AND clinic_id = $2 AND encounter_id = $3
           AND patient_id = $10 AND status IN ('DRAFT', 'DRAFT_AI_GENERATED')
           AND sign_intent_key_hash = $8
         RETURNING ${RETURNING_COLUMNS}`,
        [
          input.context.tenantId,
          input.context.clinicId,
          input.encounterId,
          input.actorId,
          JSON.stringify(input.medicationRequestIds),
          input.sign.acknowledgmentCode ?? null,
          input.sign.acknowledgmentText ?? null,
          signKeyHash,
          input.correlationId,
          input.patientId,
        ],
      );
      if (!updated.rows[0]) {
        throw new AppError(
          409,
          "PRESCRIPTION_SIGN_IN_PROGRESS",
          "处方签署状态已改变，请使用原操作键重试。",
          false,
        );
      }
      return toDraft(updated.rows[0]!);
    });
  }

  async reserveSign(input: ReservePrescriptionSignInput): Promise<void> {
    await this.database.transaction(async (tx) => {
      const existing = await this.requireDraft(tx, input, true);
      const keyHash = hash(`prescription-sign:${input.idempotencyKey}`);
      if (existing.status === "SIGNED") {
        if (
          existing.idempotency_key_hash !== keyHash ||
          existing.signed_by !== input.actorId ||
          existing.sign_acknowledgment_code !==
            (input.sign.acknowledgmentCode ?? null) ||
          existing.sign_acknowledgment_text !==
            (input.sign.acknowledgmentText ?? null)
        ) {
          throw new AppError(
            409,
            "IDEMPOTENCY_KEY_REUSED",
            "已签署处方与重放请求不一致。",
            false,
          );
        }
        return;
      }
      assertEditable(existing.status);
      if (
        existing.version !== input.expectedVersion ||
        existing.content_hash !== input.expectedContentHash ||
        existing.safety_result_hash !==
          (input.expectedSafetyResultHash ?? null) ||
        existing.safety_snapshot_hash !==
          (input.expectedSafetySnapshotHash ?? null)
      ) {
        throw new AppError(
          409,
          "PRESCRIPTION_VERSION_CONFLICT",
          "处方或安全检查已变化，请刷新后重新审阅。",
          false,
        );
      }
      const payloadHash = signIntentPayloadHash(existing, input);
      if (existing.sign_intent_key_hash) {
        if (
          existing.sign_intent_key_hash !== keyHash ||
          existing.sign_intent_payload_hash !== payloadHash ||
          existing.sign_intent_actor_id !== input.actorId
        ) {
          throw new AppError(
            409,
            "IDEMPOTENCY_KEY_REUSED",
            "同一处方已有不同的正式签署请求待对账。",
            false,
          );
        }
        return;
      }
      const boundSafety = boundSafetyFromRow(existing);
      const gate = evaluatePrescriptionSignGate({
        status: existing.status,
        contentHash: existing.content_hash,
        lines: parseJson<PrescriptionLineInput[]>(existing.lines_json),
        ...(boundSafety ? { boundSafety } : {}),
        ...(input.sign.acknowledgmentCode
          ? { acknowledgmentCode: input.sign.acknowledgmentCode }
          : {}),
        ...(input.sign.acknowledgmentText
          ? { acknowledgmentText: input.sign.acknowledgmentText }
          : {}),
      });
      if (!gate.allowed) {
        throw new AppError(409, gate.code, gate.message, false);
      }
      const reserved = await tx.query(
        `UPDATE prescription_draft SET sign_intent_key_hash = $5,
           sign_intent_payload_hash = $6, sign_intent_actor_id = $7,
           sign_intent_started_at = CURRENT_TIMESTAMP, last_correlation_id = $8
         WHERE tenant_id = $1 AND clinic_id = $2 AND encounter_id = $3
           AND patient_id = $4 AND sign_intent_key_hash IS NULL
         RETURNING sign_intent_key_hash`,
        [
          input.context.tenantId,
          input.context.clinicId,
          input.encounterId,
          input.patientId,
          keyHash,
          payloadHash,
          input.actorId,
          input.correlationId,
        ],
      );
      if (!reserved.rows[0]) {
        throw new AppError(
          409,
          "PRESCRIPTION_SIGN_IN_PROGRESS",
          "正式处方签署尚未对账完成，请使用原操作键恢复。",
          false,
        );
      }
    });
  }

  async declineDraft(
    input: DeclinePrescriptionDraftInput,
  ): Promise<PrescriptionDraft> {
    return this.database.transaction(async (tx) => {
      const existing = await this.requireDraft(tx, input);
      assertEditable(existing.status);
      assertNoPendingSign(existing);
      const updated = await tx.query<PrescriptionDraftRow>(
        `UPDATE prescription_draft
         SET status = 'DECLINED', decline_reason_code = $4,
             decline_reason_detail = $5, idempotency_key_hash = $6,
             last_correlation_id = $7, updated_at = CURRENT_TIMESTAMP
         WHERE tenant_id = $1 AND clinic_id = $2 AND encounter_id = $3
           AND patient_id = $8 AND sign_intent_key_hash IS NULL
         RETURNING ${RETURNING_COLUMNS}`,
        [
          input.context.tenantId,
          input.context.clinicId,
          input.encounterId,
          input.decline.reasonCode,
          input.decline.reasonDetail ?? null,
          hash(input.idempotencyKey),
          input.correlationId,
          input.patientId,
        ],
      );
      if (!updated.rows[0]) {
        throw new AppError(
          409,
          "PRESCRIPTION_SIGN_IN_PROGRESS",
          "正式处方签署尚未对账完成，请使用原操作键恢复。",
          false,
        );
      }
      return toDraft(updated.rows[0]!);
    });
  }

  private async requireDraft(
    tx: SqlExecutor,
    input: {
      context: SavePrescriptionDraftInput["context"];
      encounterId: string;
      patientId: string;
    },
    forUpdate = false,
  ): Promise<PrescriptionDraftRow> {
    const existing = await tx.query<PrescriptionDraftRow>(
      `SELECT ${RETURNING_COLUMNS}
       FROM prescription_draft
       WHERE tenant_id = $1 AND clinic_id = $2 AND encounter_id = $3 AND patient_id = $4
       ${forUpdate ? "FOR UPDATE" : ""}`,
      [
        input.context.tenantId,
        input.context.clinicId,
        input.encounterId,
        input.patientId,
      ],
    );
    const row = existing.rows[0];
    if (!row) {
      throw new AppError(
        404,
        "PRESCRIPTION_DRAFT_NOT_FOUND",
        "未找到当前接诊的处方草稿。",
        false,
      );
    }
    return row;
  }
}
