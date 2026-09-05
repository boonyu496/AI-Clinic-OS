import type { ClinicalRecordGateway } from "../ports/clinical-record-gateway.js";
import type { ClinicalWriteIntentRepository } from "../ports/clinical-write-intent-repository.js";

export class ClinicalWriteReconciler {
  constructor(
    private readonly gateway: ClinicalRecordGateway,
    private readonly repository: ClinicalWriteIntentRepository,
  ) {}

  async reconcileOutstanding(
    correlationId: string,
    limit = 50,
  ): Promise<{ examined: number; reconciled: number; failed: number }> {
    const candidates = await this.repository.listOutstanding(
      Math.max(1, Math.min(limit, 100)),
    );
    let reconciled = 0;
    let failed = 0;
    for (const candidate of candidates) {
      try {
        const isVital = candidate.operation === "VITAL_SIGN_RECORD";
        const resource = isVital
          ? await this.gateway.findVitalSignByIdempotencyReference(
              candidate.context,
              candidate.patientId,
              candidate.idempotencyReference,
            )
          : await this.gateway.findAllergyByIdempotencyReference(
              candidate.context,
              candidate.patientId,
              candidate.idempotencyReference,
            );
        if (!resource) continue;
        await this.repository.recordSuccess({
          intentId: candidate.intentId,
          eventType: "CLINICAL_WRITE_RECONCILED",
          resourceType: isVital ? "Observation" : "AllergyIntolerance",
          resourceId: resource.id,
          resourceVersion: resource.version,
          correlationId,
        });
        reconciled += 1;
      } catch {
        failed += 1;
      }
    }
    return { examined: candidates.length, reconciled, failed };
  }
}
