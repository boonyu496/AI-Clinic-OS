import type { MedicationCandidateItem } from "../domain/medication-candidates.js";

export const l4MedicationCandidateGeneratedEvent =
  "L4_MEDICATION_CANDIDATE_GENERATED" as const;

export interface MedicationCandidateAuditInput {
  event: typeof l4MedicationCandidateGeneratedEvent;
  tenantId: string;
  clinicId: string;
  patientId: string;
  encounterId: string;
  actorId: string;
  actorRole: string;
  correlationId: string;
  proposerId: string;
  proposerVersion: string;
  promptVersion: string;
  snapshotHash: string;
  inputHash: string;
  outputHash: string;
  candidateCount: number;
  abstentionCode: string | null;
  knowledgeDegraded: boolean;
}

export interface MedicationCandidateAuditRepository {
  recordGeneration(input: MedicationCandidateAuditInput): Promise<void>;
}

export interface MedicationCandidateRunRecord {
  runId: string;
  tenantId: string;
  clinicId: string;
  encounterId: string;
  patientId: string;
  createdAt: string;
  candidates: MedicationCandidateItem[];
}

export interface MedicationCandidateRunRepository {
  save(run: MedicationCandidateRunRecord): Promise<void>;
  findCandidate(input: {
    tenantId: string;
    clinicId: string;
    encounterId: string;
    candidateId: string;
  }): Promise<MedicationCandidateItem | undefined>;
}
