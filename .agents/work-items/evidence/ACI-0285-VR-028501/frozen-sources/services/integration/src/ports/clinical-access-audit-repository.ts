import type { RequestContext } from "../domain/patient.js";

export type ClinicalReadEvent =
  "VITAL_SIGNS_VIEWED" | "ALLERGY_HISTORY_VIEWED" | "CLINICAL_HISTORY_VIEWED";

export interface ClinicalReadAuditInput {
  context: RequestContext;
  eventType: ClinicalReadEvent;
  patientId: string;
  encounterId?: string;
  actorId: string;
  actorRole: string;
  correlationId: string;
  resourceIds: readonly string[];
}

export interface ClinicalAccessAuditRepository {
  recordRead(input: ClinicalReadAuditInput): Promise<void>;
}
