import { randomUUID } from "node:crypto";
import {
  decideMedicationCandidateApplyReceipt,
  type MedicationCandidateApplyReceipt,
} from "../domain/medication-candidate-apply.js";
import type { MedicationCandidateItem } from "../domain/medication-candidates.js";
import type { PrescriptionDraft } from "../domain/prescription.js";
import { AppError } from "../errors.js";
import type {
  FindMedicationCandidateApplyReceiptInput,
  MedicationCandidateApplyAuditInput,
  MedicationCandidateApplyCommitInput,
  MedicationCandidateApplyCommitResult,
  MedicationCandidateApplyReceiptRepository,
  MedicationCandidateApplyWriter,
  MedicationCandidateAuditInput,
  MedicationCandidateAuditRepository,
  MedicationCandidateRunRecord,
  MedicationCandidateRunRepository,
} from "../ports/medication-candidate-audit-repository.js";
import { PostgresPrescriptionDraftRepository } from "./prescription-draft-repository.js";
import {
  SqlTransactionCommitUnknownError,
  type SqlExecutor,
  type TransactionalSqlExecutor,
} from "./encounter-note-repository.js";

interface RunRow {
  run_id: string;
  tenant_id: string;
  clinic_id: string;
  encounter_id: string;
  patient_id: string;
  candidates_json: MedicationCandidateItem[] | string;
  created_at: Date | string;
}

interface ReceiptRow {
  tenant_id: string;
  clinic_id: string;
  actor_id: string;
  idempotency_key: string;
  payload_hash: string;
  status: string;
  encounter_id: string;
  patient_id: string;
  candidate_id: string;
  draft_id: string | null;
  draft_version: number | null;
  response_json: PrescriptionDraft | string | null;
  correlation_id: string;
  created_at: Date | string;
}

function asIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

function parseJson<T>(value: T | string | null): T | null {
  if (value === null) return null;
  return typeof value === "string" ? (JSON.parse(value) as T) : value;
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "23505"
  );
}

function toReceipt(row: ReceiptRow): MedicationCandidateApplyReceipt {
  return {
    tenantId: row.tenant_id,
    clinicId: row.clinic_id,
    actorId: row.actor_id,
    idempotencyKey: row.idempotency_key,
    payloadHash: row.payload_hash,
    status: row.status as MedicationCandidateApplyReceipt["status"],
    encounterId: row.encounter_id,
    patientId: row.patient_id,
    candidateId: row.candidate_id,
    draftVersion: row.draft_version,
    draft: parseJson<PrescriptionDraft>(row.response_json),
    correlationId: row.correlation_id,
    createdAt: asIso(row.created_at),
  };
}

const receiptSelect = `SELECT tenant_id, clinic_id, actor_id, idempotency_key, payload_hash,
              status, encounter_id, patient_id, candidate_id, draft_id,
              draft_version, response_json, correlation_id, created_at
         FROM medication_candidate_apply_receipt`;

export class PostgresMedicationCandidateStore
  implements
    MedicationCandidateRunRepository,
    MedicationCandidateAuditRepository,
    MedicationCandidateApplyReceiptRepository,
    MedicationCandidateApplyWriter
{
  private readonly drafts: PostgresPrescriptionDraftRepository;

  constructor(private readonly database: TransactionalSqlExecutor) {
    this.drafts = new PostgresPrescriptionDraftRepository(database);
  }

  async save(run: MedicationCandidateRunRecord): Promise<void> {
    await this.database.query(
      `INSERT INTO medication_candidate_run (
         run_id, tenant_id, clinic_id, encounter_id, patient_id,
         candidates_json, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)`,
      [
        run.runId,
        run.tenantId,
        run.clinicId,
        run.encounterId,
        run.patientId,
        JSON.stringify(run.candidates),
        run.createdAt,
      ],
    );
  }

  async findCandidate(input: {
    tenantId: string;
    clinicId: string;
    encounterId: string;
    candidateId: string;
  }): Promise<MedicationCandidateItem | undefined> {
    const result = await this.database.query<RunRow>(
      `SELECT run_id, tenant_id, clinic_id, encounter_id, patient_id,
              candidates_json, created_at
         FROM medication_candidate_run
        WHERE tenant_id = $1 AND clinic_id = $2 AND encounter_id = $3
        ORDER BY created_at DESC`,
      [input.tenantId, input.clinicId, input.encounterId],
    );
    for (const row of result.rows) {
      const candidates =
        parseJson<MedicationCandidateItem[]>(row.candidates_json) ?? [];
      const found = candidates.find(
        (item) => item.candidateId === input.candidateId,
      );
      if (found) {
        return found;
      }
    }
    return undefined;
  }

  async recordGeneration(input: MedicationCandidateAuditInput): Promise<void> {
    await this.insertAudit(this.database, {
      event: input.event,
      tenantId: input.tenantId,
      clinicId: input.clinicId,
      patientId: input.patientId,
      encounterId: input.encounterId,
      actorId: input.actorId,
      actorRole: input.actorRole,
      correlationId: input.correlationId,
      payload: input,
    });
  }

  async recordApply(input: MedicationCandidateApplyAuditInput): Promise<void> {
    await this.insertAudit(this.database, {
      event: input.event,
      tenantId: input.tenantId,
      clinicId: input.clinicId,
      patientId: input.patientId,
      encounterId: input.encounterId,
      actorId: input.actorId,
      actorRole: input.actorRole,
      correlationId: input.correlationId,
      payload: input,
    });
  }

  async find(
    input: FindMedicationCandidateApplyReceiptInput,
  ): Promise<MedicationCandidateApplyReceipt | undefined> {
    return this.findOn(this.database, input);
  }

  async recordSucceeded(input: {
    receipt: Omit<
      MedicationCandidateApplyReceipt,
      "status" | "draftVersion"
    > & {
      status?: "SUCCEEDED";
      draftVersion: number;
    };
  }): Promise<MedicationCandidateApplyReceipt> {
    return this.insertSucceeded(this.database, input.receipt);
  }

  async recordUnknown(input: {
    tenantId: string;
    clinicId: string;
    actorId: string;
    idempotencyKey: string;
    payloadHash: string;
    encounterId: string;
    patientId: string;
    candidateId: string;
    correlationId: string;
  }): Promise<void> {
    await this.database.query(
      `INSERT INTO medication_candidate_apply_receipt (
         tenant_id, clinic_id, actor_id, idempotency_key, payload_hash, status,
         encounter_id, patient_id, candidate_id, correlation_id
       ) VALUES ($1, $2, $3, $4, $5, 'OUTCOME_UNKNOWN', $6, $7, $8, $9)
       ON CONFLICT (tenant_id, clinic_id, actor_id, idempotency_key)
       DO UPDATE SET status = CASE
         WHEN medication_candidate_apply_receipt.status = 'SUCCEEDED'
         THEN medication_candidate_apply_receipt.status
         ELSE 'OUTCOME_UNKNOWN'
       END`,
      [
        input.tenantId,
        input.clinicId,
        input.actorId,
        input.idempotencyKey,
        input.payloadHash,
        input.encounterId,
        input.patientId,
        input.candidateId,
        input.correlationId,
      ],
    );
  }

  async commitApply(
    input: MedicationCandidateApplyCommitInput,
  ): Promise<MedicationCandidateApplyCommitResult> {
    try {
      return await this.database.transaction(async (tx) => {
        const existing = await this.findOn(tx, input);
        const decision = decideMedicationCandidateApplyReceipt({
          existing,
          payloadHash: input.payloadHash,
        });
        if (decision.kind === "replay") {
          return { kind: "replay" as const, receipt: decision.receipt };
        }
        if (decision.kind === "conflict") {
          throw new AppError(
            409,
            "MEDICATION_CANDIDATE_APPLY_IDEMPOTENCY_CONFLICT",
            "同一操作键已用于不同点选内容，不能重复写入处方草稿。",
            false,
          );
        }
        if (decision.kind === "unknown") {
          throw new AppError(
            503,
            "MEDICATION_CANDIDATE_APPLY_OUTCOME_UNKNOWN",
            "原操作键的点选结果尚未核实，请按原键对账，不要换新键重试。",
            true,
          );
        }
        const draft = await this.drafts.saveDraftWith(tx, input.draftSave);
        await this.insertAudit(tx, {
          event: input.applyAudit.event,
          tenantId: input.applyAudit.tenantId,
          clinicId: input.applyAudit.clinicId,
          patientId: input.applyAudit.patientId,
          encounterId: input.applyAudit.encounterId,
          actorId: input.applyAudit.actorId,
          actorRole: input.applyAudit.actorRole,
          correlationId: input.applyAudit.correlationId,
          payload: { ...input.applyAudit, draftVersion: draft.version },
        });
        try {
          const receipt = await this.insertSucceeded(tx, {
            tenantId: input.tenantId,
            clinicId: input.clinicId,
            actorId: input.actorId,
            idempotencyKey: input.idempotencyKey,
            payloadHash: input.payloadHash,
            encounterId: input.encounterId,
            patientId: input.patientId,
            candidateId: input.candidateId,
            draftVersion: draft.version,
            draft,
            correlationId: input.correlationId,
            createdAt: new Date().toISOString(),
          });
          return { kind: "saved" as const, draft, receipt };
        } catch (error) {
          if (!isUniqueViolation(error)) {
            throw error;
          }
          const raced = await this.findOn(tx, input);
          const racedDecision = decideMedicationCandidateApplyReceipt({
            existing: raced,
            payloadHash: input.payloadHash,
          });
          if (racedDecision.kind === "replay") {
            return { kind: "replay" as const, receipt: racedDecision.receipt };
          }
          if (racedDecision.kind === "unknown") {
            throw new AppError(
              503,
              "MEDICATION_CANDIDATE_APPLY_OUTCOME_UNKNOWN",
              "原操作键的点选结果尚未核实，请按原键对账，不要换新键重试。",
              true,
            );
          }
          throw new AppError(
            409,
            "MEDICATION_CANDIDATE_APPLY_IDEMPOTENCY_CONFLICT",
            "同一操作键已用于不同点选内容，不能重复写入处方草稿。",
            false,
          );
        }
      });
    } catch (error) {
      if (error instanceof SqlTransactionCommitUnknownError) {
        await this.recordUnknown(input).catch(() => undefined);
        throw new AppError(
          503,
          "MEDICATION_CANDIDATE_APPLY_OUTCOME_UNKNOWN",
          "点选提交结果不明，请按原操作键对账，不要换新键重试。",
          true,
        );
      }
      throw error;
    }
  }

  private async findOn(
    executor: SqlExecutor,
    input: FindMedicationCandidateApplyReceiptInput,
  ): Promise<MedicationCandidateApplyReceipt | undefined> {
    const result = await executor.query<ReceiptRow>(
      `${receiptSelect}
        WHERE tenant_id = $1 AND clinic_id = $2
          AND actor_id = $3 AND idempotency_key = $4`,
      [input.tenantId, input.clinicId, input.actorId, input.idempotencyKey],
    );
    return result.rows[0] ? toReceipt(result.rows[0]) : undefined;
  }

  private async insertSucceeded(
    executor: SqlExecutor,
    receipt: Omit<MedicationCandidateApplyReceipt, "status"> & {
      status?: "SUCCEEDED";
    },
  ): Promise<MedicationCandidateApplyReceipt> {
    const result = await executor.query<ReceiptRow>(
      `INSERT INTO medication_candidate_apply_receipt (
         tenant_id, clinic_id, actor_id, idempotency_key, payload_hash, status,
         encounter_id, patient_id, candidate_id, draft_id, draft_version,
         response_json, correlation_id
       ) VALUES (
         $1, $2, $3, $4, $5, 'SUCCEEDED', $6, $7, $8, $9, $10, $11::jsonb, $12
       )
       RETURNING tenant_id, clinic_id, actor_id, idempotency_key, payload_hash,
                 status, encounter_id, patient_id, candidate_id, draft_id,
                 draft_version, response_json, correlation_id, created_at`,
      [
        receipt.tenantId,
        receipt.clinicId,
        receipt.actorId,
        receipt.idempotencyKey,
        receipt.payloadHash,
        receipt.encounterId,
        receipt.patientId,
        receipt.candidateId,
        receipt.draft?.id ?? null,
        receipt.draftVersion,
        JSON.stringify(receipt.draft),
        receipt.correlationId,
      ],
    );
    return toReceipt(result.rows[0]!);
  }

  private async insertAudit(
    executor: SqlExecutor,
    input: {
      event: string;
      tenantId: string;
      clinicId: string;
      patientId: string;
      encounterId: string;
      actorId: string;
      actorRole: string;
      correlationId: string;
      payload: unknown;
    },
  ): Promise<void> {
    await executor.query(
      `INSERT INTO medication_candidate_audit (
         id, event, tenant_id, clinic_id, patient_id, encounter_id,
         actor_id, actor_role, correlation_id, payload_json
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb)`,
      [
        randomUUID(),
        input.event,
        input.tenantId,
        input.clinicId,
        input.patientId,
        input.encounterId,
        input.actorId,
        input.actorRole,
        input.correlationId,
        JSON.stringify(input.payload),
      ],
    );
  }
}
