import type {
  PrescriptionSafetyAuditRepository,
  PrescriptionSafetyEvaluationAuditInput,
} from "../../ports/prescription-safety-audit-repository.js";

export class InMemoryPrescriptionSafetyAuditRepository implements PrescriptionSafetyAuditRepository {
  readonly records: PrescriptionSafetyEvaluationAuditInput[] = [];

  async recordEvaluation(
    input: PrescriptionSafetyEvaluationAuditInput,
  ): Promise<void> {
    this.records.push(input);
  }
}
