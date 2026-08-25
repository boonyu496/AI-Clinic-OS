export type ClinicalRecordAuditAction =
  "VITAL_SIGN_CREATE" | "ALLERGY_CREATE" | "ALLERGY_READ";

export type ClinicalRecordAuditOutcome = "ATTEMPTED" | "SUCCEEDED";

export interface ClinicalRecordAuditInput {
  tenantId: string;
  clinicId: string;
  actorId: string;
  actorRole: string;
  correlationId: string;
  action: ClinicalRecordAuditAction;
  outcome: ClinicalRecordAuditOutcome;
  patientId: string;
  encounterId?: string;
  resourceType?: "Observation" | "AllergyIntolerance";
  resourceId?: string;
  idempotencyKey?: string;
}

export interface ClinicalRecordAuditRepository {
  append(input: ClinicalRecordAuditInput): Promise<void>;
}
