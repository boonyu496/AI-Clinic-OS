import type { MedicationCandidateItem } from "../../domain/medication-candidates.js";
import type {
  MedicationCandidateRunRecord,
  MedicationCandidateRunRepository,
} from "../../ports/medication-candidate-audit-repository.js";

export class InMemoryMedicationCandidateRunRepository implements MedicationCandidateRunRepository {
  private readonly runs: MedicationCandidateRunRecord[] = [];

  async save(run: MedicationCandidateRunRecord): Promise<void> {
    this.runs.unshift({
      ...run,
      candidates: run.candidates.map((item) => ({ ...item })),
    });
  }

  async findCandidate(input: {
    tenantId: string;
    clinicId: string;
    encounterId: string;
    candidateId: string;
  }): Promise<MedicationCandidateItem | undefined> {
    for (const run of this.runs) {
      if (
        run.tenantId !== input.tenantId ||
        run.clinicId !== input.clinicId ||
        run.encounterId !== input.encounterId
      ) {
        continue;
      }
      const found = run.candidates.find(
        (item) => item.candidateId === input.candidateId,
      );
      if (found) {
        return found;
      }
    }
    return undefined;
  }
}
