export interface PrescriptionSafetyEvaluationAuditInput {
  tenantId: string;
  clinicId: string;
  patientId: string;
  encounterId?: string;
  actorId: string;
  actorRole: string;
  correlationId: string;
  rulePackId: string;
  rulePackVersion: string;
  rulePackContentHash: string;
  overallOutcome: string;
  requestHash: string;
  resultHash: string;
}

export interface PrescriptionSafetyAuditRepository {
  recordEvaluation(
    input: PrescriptionSafetyEvaluationAuditInput,
  ): Promise<void>;
}
