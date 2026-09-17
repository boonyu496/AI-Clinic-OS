import type { ClinicalRecordGateway } from "../ports/clinical-record-gateway.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { ClinicalWriteIntentRepository } from "../ports/clinical-write-intent-repository.js";

export class ClinicalWriteReconciler {
  constructor(
    private readonly gateway: ClinicalRecordGateway &
      Pick<ClinicalGateway, "findCompletedEncounterByIdempotencyReference">,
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
        if (candidate.operation === "ENCOUNTER_COMPLETE") {
          if (
            !candidate.encounterId ||
            !this.gateway.findCompletedEncounterByIdempotencyReference
          ) {
            failed += 1;
            continue;
          }
          const encounter =
            await this.gateway.findCompletedEncounterByIdempotencyReference(
              candidate.context,
              candidate.patientId,
              candidate.idempotencyReference,
            );
          if (!encounter || encounter.id !== candidate.encounterId) continue;
          await this.repository.recordSuccess({
            intentId: candidate.intentId,
            eventType: "CLINICAL_WRITE_RECONCILED",
            resourceType: "Encounter",
            resourceId: encounter.id,
            resourceVersion: encounter.version,
            correlationId,
          });
          reconciled += 1;
          continue;
        }
        if (candidate.operation === "CONDITION_CONFIRM") {
          if (
            !candidate.encounterId ||
            !this.gateway.findConditionByIdempotencyReference
          ) {
            failed += 1;
            continue;
          }
          const condition =
            await this.gateway.findConditionByIdempotencyReference(
              candidate.context,
              candidate.patientId,
              candidate.encounterId,
              candidate.idempotencyReference,
            );
          if (
            !condition ||
            condition.encounterId !== candidate.encounterId ||
            condition.verificationStatus !== "confirmed" ||
            condition.clinicalStatus !== "active"
          ) {
            continue;
          }
          await this.repository.recordSuccess({
            intentId: candidate.intentId,
            eventType: "CLINICAL_WRITE_RECONCILED",
            resourceType: "Condition",
            resourceId: condition.id,
            resourceVersion: condition.version,
            correlationId,
          });
          reconciled += 1;
          continue;
        }
        if (candidate.operation === "CONDITION_VOID") {
          if (
            !candidate.encounterId ||
            !this.gateway.findConditionByIdempotencyReference
          ) {
            failed += 1;
            continue;
          }
          const condition =
            await this.gateway.findConditionByIdempotencyReference(
              candidate.context,
              candidate.patientId,
              candidate.encounterId,
              candidate.idempotencyReference,
            );
          if (
            !condition ||
            condition.encounterId !== candidate.encounterId ||
            condition.verificationStatus !== "entered-in-error"
          ) {
            continue;
          }
          await this.repository.recordSuccess({
            intentId: candidate.intentId,
            eventType: "CLINICAL_WRITE_RECONCILED",
            resourceType: "Condition",
            resourceId: condition.id,
            resourceVersion: condition.version,
            correlationId,
          });
          reconciled += 1;
          continue;
        }
        const isVital =
          candidate.operation === "VITAL_SIGN_RECORD" ||
          candidate.operation === "VITAL_SIGN_CORRECT";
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
