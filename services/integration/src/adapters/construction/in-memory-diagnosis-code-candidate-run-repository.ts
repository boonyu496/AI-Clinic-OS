import { createHash, randomUUID } from "node:crypto";
import { AppError } from "../../errors.js";
import type {
  DiagnosisCandidateRunRecord,
  DiagnosisCodeCandidateRunRepository,
  ReviewDiagnosisCandidateRunInput,
  SaveDiagnosisCandidateRunInput,
} from "../../ports/diagnosis-code-candidate-run-repository.js";

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export class InMemoryDiagnosisCodeCandidateRunRepository implements DiagnosisCodeCandidateRunRepository {
  readonly runs: DiagnosisCandidateRunRecord[] = [];
  readonly reviews: Array<{
    runId: string;
    action: "ACCEPTED" | "IGNORED";
    candidateIndex: number;
  }> = [];
  readonly idempotency = new Map<string, string>();
  failNextWrite = false;

  async saveRun(
    input: SaveDiagnosisCandidateRunInput,
  ): Promise<DiagnosisCandidateRunRecord> {
    if (this.failNextWrite) {
      this.failNextWrite = false;
      throw new AppError(
        503,
        "DIAGNOSIS_CANDIDATE_AUDIT_FAILED",
        "编码候选审计未能写入，未返回候选结果。",
        true,
      );
    }
    const key = hash(
      [
        input.context.tenantId,
        input.context.clinicId,
        input.idempotencyKey,
      ].join(":"),
    );
    const existingId = this.idempotency.get(key);
    if (existingId) {
      const existing = this.runs.find((run) => run.id === existingId);
      if (existing && existing.requestHash === input.requestHash) {
        return existing;
      }
      throw new AppError(
        409,
        "IDEMPOTENCY_KEY_REUSED",
        "同一幂等键不能用于不同编码候选请求。",
        false,
      );
    }
    const record: DiagnosisCandidateRunRecord = {
      id: randomUUID(),
      tenantId: input.context.tenantId,
      clinicId: input.context.clinicId,
      patientId: input.patientId,
      encounterId: input.encounterId,
      doctorId: input.doctorId,
      promptVersion: input.promptVersion,
      requestHash: input.requestHash,
      outcome: input.outcome,
      redFlag: input.redFlag,
      items: input.items,
      correlationId: input.correlationId,
      ...(input.recordAiRun ? { aiRunId: randomUUID() } : {}),
      ...(input.responseHash ? { responseHash: input.responseHash } : {}),
      ...(input.catalogReleaseId
        ? { catalogReleaseId: input.catalogReleaseId }
        : {}),
      ...(input.catalogVersionLabel
        ? { catalogVersionLabel: input.catalogVersionLabel }
        : {}),
    };
    this.runs.push(record);
    this.idempotency.set(key, record.id);
    return record;
  }

  async reviewRun(input: ReviewDiagnosisCandidateRunInput): Promise<void> {
    if (this.failNextWrite) {
      this.failNextWrite = false;
      throw new AppError(
        503,
        "DIAGNOSIS_CANDIDATE_AUDIT_FAILED",
        "编码候选选用记录未能写入。",
        true,
      );
    }
    const run = this.runs.find(
      (item) =>
        item.id === input.runId &&
        item.tenantId === input.context.tenantId &&
        item.clinicId === input.context.clinicId &&
        item.encounterId === input.encounterId &&
        item.patientId === input.patientId,
    );
    if (!run) {
      throw new AppError(
        404,
        "DIAGNOSIS_CANDIDATE_RUN_NOT_FOUND",
        "未找到该编码候选记录。",
        false,
      );
    }
    if (input.candidateIndex < 0 || input.candidateIndex >= run.items.length) {
      throw new AppError(
        400,
        "DIAGNOSIS_CANDIDATE_INDEX_INVALID",
        "候选序号不正确。",
        false,
      );
    }
    this.reviews.push({
      runId: run.id,
      action: input.action,
      candidateIndex: input.candidateIndex,
    });
  }
}
