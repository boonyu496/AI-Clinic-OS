import type {
  MedicationCandidateApplyAuditInput,
  MedicationCandidateAuditInput,
  MedicationCandidateAuditRepository,
} from "../../ports/medication-candidate-audit-repository.js";

export class InMemoryMedicationCandidateAuditRepository implements MedicationCandidateAuditRepository {
  readonly records: MedicationCandidateAuditInput[] = [];
  readonly applyRecords: MedicationCandidateApplyAuditInput[] = [];
  failApply = false;

  async recordGeneration(input: MedicationCandidateAuditInput): Promise<void> {
    if (input.event !== "L4_MEDICATION_CANDIDATE_GENERATED") {
      throw new Error("L4 medication candidate audit event mismatch.");
    }
    this.records.push({ ...input });
  }

  async recordApply(input: MedicationCandidateApplyAuditInput): Promise<void> {
    if (input.event !== "L4_MEDICATION_CANDIDATE_APPLIED") {
      throw new Error("L4 medication candidate apply audit event mismatch.");
    }
    if (this.failApply) {
      throw new Error("synthetic L4 apply audit failure");
    }
    this.applyRecords.push({ ...input });
  }
}
