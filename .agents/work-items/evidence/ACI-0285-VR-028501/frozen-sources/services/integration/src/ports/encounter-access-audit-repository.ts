export interface EncounterSummaryReadAuditInput {
  tenantId: string;
  clinicId: string;
  patientId: string;
  encounterId: string;
  actorId: string;
  actorRole: string;
  correlationId: string;
}

export interface EncounterAccessAuditRepository {
  recordEncounterSummaryRead(
    input: EncounterSummaryReadAuditInput,
  ): Promise<void>;
}
