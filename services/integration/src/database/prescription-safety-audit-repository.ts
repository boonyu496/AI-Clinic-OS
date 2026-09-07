import { randomUUID } from "node:crypto";
import type {
  PrescriptionSafetyAuditRepository,
  PrescriptionSafetyEvaluationAuditInput,
} from "../ports/prescription-safety-audit-repository.js";
import type { SqlExecutor } from "./encounter-note-repository.js";

export class PostgresPrescriptionSafetyAuditRepository implements PrescriptionSafetyAuditRepository {
  constructor(private readonly database: SqlExecutor) {}

  async recordEvaluation(
    input: PrescriptionSafetyEvaluationAuditInput,
  ): Promise<void> {
    await this.database.query(
      `INSERT INTO prescription_safety_evaluation_audit (
        id, tenant_id, clinic_id, event_type, actor_id, actor_role, patient_id,
        encounter_id, correlation_id, rule_pack_id, rule_pack_version,
        rule_pack_content_hash, overall_outcome, request_hash, result_hash
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
      [
        randomUUID(),
        input.tenantId,
        input.clinicId,
        "PRESCRIPTION_SAFETY_EVALUATED",
        input.actorId,
        input.actorRole,
        input.patientId,
        input.encounterId ?? null,
        input.correlationId,
        input.rulePackId,
        input.rulePackVersion,
        input.rulePackContentHash,
        input.overallOutcome,
        input.requestHash,
        input.resultHash,
      ],
    );
  }
}
