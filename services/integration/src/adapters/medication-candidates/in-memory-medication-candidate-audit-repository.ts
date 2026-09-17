import type {
  MedicationCandidateAuditInput,
  MedicationCandidateAuditRepository,
  l4MedicationCandidateGeneratedEvent,
} from "../../ports/medication-candidate-audit-repository.js";

export class InMemoryMedicationCandidateAuditRepository implements MedicationCandidateAuditRepository {
  readonly records: MedicationCandidateAuditInput[] = [];

  async recordGeneration(input: MedicationCandidateAuditInput): Promise<void> {
    const event: typeof l4MedicationCandidateGeneratedEvent = input.event;
    if (event !== "L4_MEDICATION_CANDIDATE_GENERATED") {
      throw new Error("L4 medication candidate audit event mismatch.");
    }
    this.records.push({ ...input });
  }
}
