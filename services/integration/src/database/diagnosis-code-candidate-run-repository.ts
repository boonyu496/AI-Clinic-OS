import { createHash, randomUUID } from "node:crypto";
import { AppError } from "../errors.js";
import type {
  DiagnosisCandidateRunRecord,
  DiagnosisCodeCandidateRunRepository,
  ReviewDiagnosisCandidateRunInput,
  SaveDiagnosisCandidateRunInput,
} from "../ports/diagnosis-code-candidate-run-repository.js";
import type {
  SqlExecutor,
  TransactionalSqlExecutor,
} from "./encounter-note-repository.js";

interface RunRow {
  id: string;
  tenant_id: string;
  clinic_id: string;
  patient_id: string;
  encounter_id: string;
  doctor_id: string;
  ai_run_id: string | null;
  prompt_version: string;
  request_hash: string;
  response_hash: string | null;
  catalog_release_id: string | null;
  catalog_version_label: string | null;
  outcome: DiagnosisCandidateRunRecord["outcome"];
  red_flag: boolean;
  items_json: DiagnosisCandidateRunRecord["items"];
  correlation_id: string;
}

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function mapRun(row: RunRow): DiagnosisCandidateRunRecord {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    clinicId: row.clinic_id,
    patientId: row.patient_id,
    encounterId: row.encounter_id,
    doctorId: row.doctor_id,
    promptVersion: row.prompt_version,
    requestHash: row.request_hash,
    outcome: row.outcome,
    redFlag: row.red_flag,
    items: row.items_json,
    correlationId: row.correlation_id,
    ...(row.ai_run_id ? { aiRunId: row.ai_run_id } : {}),
    ...(row.response_hash ? { responseHash: row.response_hash } : {}),
    ...(row.catalog_release_id
      ? { catalogReleaseId: row.catalog_release_id }
      : {}),
    ...(row.catalog_version_label
      ? { catalogVersionLabel: row.catalog_version_label }
      : {}),
  };
}

async function insertAiAudit(
  transaction: SqlExecutor,
  input: {
    tenantId: string;
    clinicId: string;
    patientId: string;
    encounterId: string;
    actorId: string;
    action: string;
    result: "SUCCESS" | "FAILURE";
    correlationId: string;
    aiRunId?: string;
    metadataHash?: string;
  },
): Promise<void> {
  await transaction.query(
    `INSERT INTO ai_audit_event (
      id, tenant_id, clinic_id, patient_id, encounter_id, actor_id, action,
      result, ai_run_id, correlation_id, metadata_hash
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [
      randomUUID(),
      input.tenantId,
      input.clinicId,
      input.patientId,
      input.encounterId,
      input.actorId,
      input.action,
      input.result,
      input.aiRunId ?? null,
      input.correlationId,
      input.metadataHash ?? null,
    ],
  );
}

export class PostgresDiagnosisCodeCandidateRunRepository implements DiagnosisCodeCandidateRunRepository {
  constructor(private readonly database: TransactionalSqlExecutor) {}

  async saveRun(
    input: SaveDiagnosisCandidateRunInput,
  ): Promise<DiagnosisCandidateRunRecord> {
    const idempotencyKeyHash = hash(
      [
        "diagnosis-candidate-run",
        input.context.tenantId,
        input.context.clinicId,
        input.encounterId,
        input.idempotencyKey,
      ].join(":"),
    );
    try {
      return await this.database.transaction(async (transaction) => {
        const replay = await transaction.query<RunRow>(
          `SELECT * FROM diagnosis_code_candidate_run
            WHERE tenant_id = $1 AND clinic_id = $2 AND idempotency_key_hash = $3
            FOR UPDATE`,
          [input.context.tenantId, input.context.clinicId, idempotencyKeyHash],
        );
        const existing = replay.rows[0];
        if (existing) {
          if (existing.request_hash !== input.requestHash) {
            throw new AppError(
              409,
              "IDEMPOTENCY_KEY_REUSED",
              "同一幂等键不能用于不同编码候选请求。",
              false,
            );
          }
          return mapRun(existing);
        }

        let aiRunId: string | undefined;
        if (input.recordAiRun) {
          const aiIdempotency = hash(
            ["diagnosis-candidate-ai-run", idempotencyKeyHash].join(":"),
          );
          const aiRun = await transaction.query<{ id: string }>(
            `INSERT INTO ai_run (
              id, tenant_id, clinic_id, patient_id, encounter_id, doctor_id, provider,
              model, prompt_version, request_hash, response_hash, status, error_code,
              correlation_id, idempotency_key_hash, completed_at, latency_ms
            ) VALUES (
              $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13,
              $14, $15, CURRENT_TIMESTAMP, 0
            ) RETURNING id`,
            [
              randomUUID(),
              input.context.tenantId,
              input.context.clinicId,
              input.patientId,
              input.encounterId,
              input.doctorId,
              input.provider ?? "deepseek",
              input.model ?? "unknown",
              input.promptVersion,
              input.requestHash,
              input.responseHash ?? null,
              input.outcome === "READY"
                ? "SUCCEEDED"
                : input.outcome === "ABSTAINED"
                  ? "INVALID_OUTPUT"
                  : "FAILED",
              input.errorCode ?? null,
              input.correlationId,
              aiIdempotency,
            ],
          );
          aiRunId = aiRun.rows[0]?.id;
        }

        const inserted = await transaction.query<RunRow>(
          `INSERT INTO diagnosis_code_candidate_run (
            id, tenant_id, clinic_id, patient_id, encounter_id, doctor_id, ai_run_id,
            prompt_version, request_hash, response_hash, catalog_release_id,
            catalog_version_label, outcome, red_flag, items_json, correlation_id,
            idempotency_key_hash
          ) VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15::jsonb, $16, $17
          ) RETURNING *`,
          [
            randomUUID(),
            input.context.tenantId,
            input.context.clinicId,
            input.patientId,
            input.encounterId,
            input.doctorId,
            aiRunId ?? null,
            input.promptVersion,
            input.requestHash,
            input.responseHash ?? null,
            input.catalogReleaseId ?? null,
            input.catalogVersionLabel ?? null,
            input.outcome,
            input.redFlag,
            JSON.stringify(input.items),
            input.correlationId,
            idempotencyKeyHash,
          ],
        );
        const row = inserted.rows[0];
        if (!row)
          throw new Error("diagnosis candidate run insert returned no row");
        await insertAiAudit(transaction, {
          tenantId: input.context.tenantId,
          clinicId: input.context.clinicId,
          patientId: input.patientId,
          encounterId: input.encounterId,
          actorId: input.doctorId,
          action: "DIAGNOSIS_CANDIDATE_GENERATED",
          result: "SUCCESS",
          correlationId: input.correlationId,
          metadataHash: input.requestHash,
          ...(aiRunId ? { aiRunId } : {}),
        });
        return mapRun(row);
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(
        503,
        "DIAGNOSIS_CANDIDATE_AUDIT_FAILED",
        "编码候选审计未能写入，未返回候选结果。",
        true,
        { cause: error },
      );
    }
  }

  async reviewRun(input: ReviewDiagnosisCandidateRunInput): Promise<void> {
    const idempotencyKeyHash = hash(
      [
        "diagnosis-candidate-review",
        input.context.tenantId,
        input.context.clinicId,
        input.runId,
        input.idempotencyKey,
      ].join(":"),
    );
    try {
      await this.database.transaction(async (transaction) => {
        const found = await transaction.query<RunRow>(
          `SELECT * FROM diagnosis_code_candidate_run
            WHERE id = $1 AND tenant_id = $2 AND clinic_id = $3
              AND encounter_id = $4 AND patient_id = $5
            FOR UPDATE`,
          [
            input.runId,
            input.context.tenantId,
            input.context.clinicId,
            input.encounterId,
            input.patientId,
          ],
        );
        const run = found.rows[0];
        if (!run) {
          throw new AppError(
            404,
            "DIAGNOSIS_CANDIDATE_RUN_NOT_FOUND",
            "未找到该编码候选记录。",
            false,
          );
        }
        if (
          input.candidateIndex < 0 ||
          input.candidateIndex >= run.items_json.length
        ) {
          throw new AppError(
            400,
            "DIAGNOSIS_CANDIDATE_INDEX_INVALID",
            "候选序号不正确。",
            false,
          );
        }
        const replay = await transaction.query<{ id: string }>(
          `SELECT id FROM diagnosis_code_candidate_review
            WHERE tenant_id = $1 AND clinic_id = $2 AND idempotency_key_hash = $3`,
          [input.context.tenantId, input.context.clinicId, idempotencyKeyHash],
        );
        if (replay.rows[0]) return;
        const item = run.items_json[input.candidateIndex];
        const codeHash = item?.code
          ? hash(item.code)
          : (input.codeHash ?? null);
        await transaction.query(
          `INSERT INTO diagnosis_code_candidate_review (
            id, run_id, tenant_id, clinic_id, patient_id, encounter_id, actor_id,
            action, candidate_index, code_hash, correlation_id, idempotency_key_hash
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
          [
            randomUUID(),
            run.id,
            input.context.tenantId,
            input.context.clinicId,
            input.patientId,
            input.encounterId,
            input.actorId,
            input.action,
            input.candidateIndex,
            codeHash,
            input.correlationId,
            idempotencyKeyHash,
          ],
        );
        await insertAiAudit(transaction, {
          tenantId: input.context.tenantId,
          clinicId: input.context.clinicId,
          patientId: input.patientId,
          encounterId: input.encounterId,
          actorId: input.actorId,
          action:
            input.action === "ACCEPTED"
              ? "DIAGNOSIS_CANDIDATE_ACCEPTED"
              : "DIAGNOSIS_CANDIDATE_IGNORED",
          result: "SUCCESS",
          correlationId: input.correlationId,
          metadataHash: codeHash ?? hash(String(input.candidateIndex)),
          ...(run.ai_run_id ? { aiRunId: run.ai_run_id } : {}),
        });
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(
        503,
        "DIAGNOSIS_CANDIDATE_AUDIT_FAILED",
        "编码候选选用记录未能写入。",
        true,
        { cause: error },
      );
    }
  }
}
