import type {
  PrescriptionDraft,
  PrescriptionDraftInput,
} from "../domain/prescription-draft.js";

export interface PrescriptionDraftScope {
  tenantId: string;
  clinicId: string;
}

export interface FindPrescriptionDraftInput {
  context: PrescriptionDraftScope;
  encounterId: string;
  patientId: string;
  actorId: string;
  correlationId: string;
}

export interface SavePrescriptionDraftInput {
  context: PrescriptionDraftScope;
  encounterId: string;
  patientId: string;
  authorId: string;
  idempotencyKey: string;
  correlationId: string;
  draft: PrescriptionDraftInput;
}

/**
 * Draft-only working-layer persistence contract. Implementations MUST NOT create
 * MedicationRequest resources, dispense authorizations, inventory movements, or billing records.
 */
export interface PrescriptionDraftRepository {
  findDraft(
    input: FindPrescriptionDraftInput,
  ): Promise<PrescriptionDraft | undefined>;
  saveDraft(input: SavePrescriptionDraftInput): Promise<PrescriptionDraft>;
}
