import { createHash } from "node:crypto";
import { isConfirmedConditionFact } from "../domain/clinical-history.js";
import { evaluateEncounterCompletionReadiness } from "../domain/encounter-completion.js";
import { buildStockLedger } from "../domain/stock-posting.js";
import { AppError } from "../errors.js";
import type { BillingProvider } from "../ports/billing-provider.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { ClinicalRecordGateway } from "../ports/clinical-record-gateway.js";
import type {
  ClinicalWriteIntent,
  ClinicalWriteIntentRepository,
} from "../ports/clinical-write-intent-repository.js";
import type { DispenseVerificationRepository } from "../ports/dispense-verification-repository.js";
import type { EncounterNoteRepository } from "../ports/encounter-note-repository.js";
import type { PatientConfirmationGate } from "../ports/patient-confirmation-gate.js";
import type { PrescriptionDraftRepository } from "../ports/prescription-draft-repository.js";
import type { StockPostingRepository } from "../ports/stock-posting.js";
import type { RequestContext } from "../domain/patient.js";

function hash(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function outcomeUnknown(): AppError {
  return new AppError(
    503,
    "CLINICAL_WRITE_OUTCOME_UNKNOWN",
    "接诊完成结果暂时无法确认。请保留并继续使用原 Idempotency-Key 等待对账，不要更换键重试。",
    true,
  );
}

function failureCode(error: unknown): string {
  return error instanceof AppError ? error.code : "UNHANDLED_ERROR";
}

function uncertainProviderFailure(error: unknown): boolean {
  return !(error instanceof AppError) || error.statusCode >= 500;
}

export interface EncounterCompletionApplicationDependencies {
  clinicalGateway: ClinicalGateway;
  clinicalRecordGateway: ClinicalRecordGateway;
  encounterNoteRepository: EncounterNoteRepository;
  prescriptionDraftRepository: PrescriptionDraftRepository;
  billingProvider: BillingProvider;
  dispenseVerificationRepository: DispenseVerificationRepository;
  stockPostingRepository: StockPostingRepository;
  patientConfirmationGate: PatientConfirmationGate;
  writeIntentRepository: ClinicalWriteIntentRepository;
}

export class EncounterCompletionApplicationService {
  constructor(
    private readonly dependencies: EncounterCompletionApplicationDependencies,
  ) {}

  async complete(input: {
    context: RequestContext;
    encounterId: string;
    actorId: string;
    actorRole: "DOCTOR";
    correlationId: string;
    idempotencyKey: string;
    completedAt: string;
  }) {
    const lifecycleReader =
      this.dependencies.clinicalGateway.getEncounterLifecycle;
    const completionWriter =
      this.dependencies.clinicalGateway.completeEncounter;
    const completionFinder =
      this.dependencies.clinicalGateway
        .findCompletedEncounterByIdempotencyReference;
    if (!lifecycleReader || !completionWriter || !completionFinder) {
      throw new AppError(
        503,
        "CLINICAL_PLATFORM_WRITE_UNCONFIGURED",
        "临床数据平台未配置接诊完成与恢复能力。",
        false,
      );
    }

    const lifecycle = await lifecycleReader.call(
      this.dependencies.clinicalGateway,
      input.context,
      input.encounterId,
    );
    let intent: ClinicalWriteIntent;
    try {
      intent = await this.dependencies.writeIntentRepository.begin({
        context: input.context,
        operation: "ENCOUNTER_COMPLETE",
        patientId: lifecycle.patientId,
        encounterId: lifecycle.id,
        actorId: input.actorId,
        actorRole: input.actorRole,
        correlationId: input.correlationId,
        idempotencyKey: input.idempotencyKey,
        payloadHash: hash({
          action: "ENCOUNTER_COMPLETE",
          encounterId: lifecycle.id,
          patientId: lifecycle.patientId,
          acknowledged: true,
        }),
        previousVersion: lifecycle.version,
      });
    } catch (error) {
      throw new AppError(
        503,
        "CLINICAL_AUDIT_UNAVAILABLE",
        "接诊完成审计暂时不可用，未完成接诊。",
        true,
        { cause: error },
      );
    }

    const recovered = await this.recoverIfPresent(
      input,
      lifecycle.patientId,
      intent,
      completionFinder,
    );
    if (recovered) return recovered;
    if (intent.status === "SUCCEEDED") throw outcomeUnknown();
    if (
      intent.isReplay &&
      (intent.status === "PENDING" || intent.status === "OUTCOME_UNKNOWN")
    ) {
      throw outcomeUnknown();
    }
    if (intent.status === "FAILED") {
      throw new AppError(
        409,
        "CLINICAL_WRITE_PREVIOUSLY_FAILED",
        "该幂等请求已有确定失败结果，未重复完成接诊。",
        false,
      );
    }
    if (lifecycle.status !== "in-progress") {
      await this.recordFailureOrThrow(intent.id, input, "ENCOUNTER_NOT_ACTIVE");
      throw new AppError(
        409,
        "ENCOUNTER_NOT_ACTIVE",
        "当前 Encounter 已不处于进行中状态。",
        false,
      );
    }

    let readiness;
    try {
      const [
        identityConfirmed,
        note,
        conditions,
        prescription,
        billing,
        verification,
      ] = await Promise.all([
        this.dependencies.patientConfirmationGate.findBoundEncounter({
          context: input.context,
          patientId: lifecycle.patientId,
          encounterId: lifecycle.id,
        }),
        this.dependencies.encounterNoteRepository.findDraft({
          context: input.context,
          encounterId: lifecycle.id,
          patientId: lifecycle.patientId,
          actorId: input.actorId,
          correlationId: input.correlationId,
        }),
        this.dependencies.clinicalRecordGateway.listConditions(
          input.context,
          lifecycle.patientId,
        ),
        this.dependencies.prescriptionDraftRepository.findDraft({
          context: input.context,
          encounterId: lifecycle.id,
          patientId: lifecycle.patientId,
        }),
        this.dependencies.billingProvider.getEncounterStatus(
          input.context,
          lifecycle.id,
        ),
        this.dependencies.dispenseVerificationRepository.findByEncounter({
          context: input.context,
          encounterId: lifecycle.id,
          patientId: lifecycle.patientId,
        }),
      ]);
      const postings = verification
        ? await this.dependencies.stockPostingRepository.listByEncounter({
            context: input.context,
            encounterId: lifecycle.id,
            patientId: lifecycle.patientId,
          })
        : [];
      readiness = evaluateEncounterCompletionReadiness({
        identityConfirmed,
        noteFormalState: note?.formalState,
        currentEncounterDiagnosisConfirmed: conditions.some(
          (condition) =>
            condition.encounterId === lifecycle.id &&
            isConfirmedConditionFact(condition),
        ),
        prescriptionStatus: prescription?.status,
        billingStatus: billing.status,
        dispenseVerificationPresent: Boolean(verification),
        ...(verification
          ? { stockLedger: buildStockLedger(verification, postings) }
          : {}),
      });
    } catch (error) {
      await this.recordFailureOrThrow(
        intent.id,
        input,
        "ENCOUNTER_COMPLETION_READINESS_UNAVAILABLE",
      );
      throw error instanceof AppError
        ? error
        : new AppError(
            503,
            "ENCOUNTER_COMPLETION_READINESS_UNAVAILABLE",
            "接诊完成前置状态暂时无法核验，未完成接诊。",
            true,
            { cause: error },
          );
    }
    if (!readiness.allowed) {
      await this.recordFailureOrThrow(
        intent.id,
        input,
        "ENCOUNTER_COMPLETION_BLOCKED",
      );
      throw new AppError(
        409,
        "ENCOUNTER_COMPLETION_BLOCKED",
        `接诊尚不能完成：${readiness.blockers.map((item) => item.message).join("；")}`,
        false,
      );
    }

    let encounter;
    try {
      encounter = await completionWriter.call(
        this.dependencies.clinicalGateway,
        {
          context: input.context,
          encounterId: lifecycle.id,
          patientId: lifecycle.patientId,
          completedAt: input.completedAt,
          idempotencyReference: intent.idempotencyReference,
        },
      );
    } catch (error) {
      if (uncertainProviderFailure(error)) {
        await this.markOutcomeUnknownBestEffort(intent.id, input, error);
        throw outcomeUnknown();
      }
      await this.recordFailureOrThrow(intent.id, input, failureCode(error));
      throw error;
    }

    try {
      await this.dependencies.writeIntentRepository.recordSuccess({
        intentId: intent.id,
        eventType: "ENCOUNTER_COMPLETED",
        resourceType: "Encounter",
        resourceId: encounter.id,
        resourceVersion: encounter.version,
        correlationId: input.correlationId,
        previousVersion: lifecycle.version,
      });
    } catch (error) {
      await this.markOutcomeUnknownBestEffort(intent.id, input, error);
      throw outcomeUnknown();
    }
    return { encounter, replayed: false };
  }

  private async recoverIfPresent(
    input: {
      context: RequestContext;
      encounterId: string;
      correlationId: string;
    },
    patientId: string,
    intent: ClinicalWriteIntent,
    finder: NonNullable<
      ClinicalGateway["findCompletedEncounterByIdempotencyReference"]
    >,
  ) {
    if (!intent.isReplay && intent.status !== "SUCCEEDED") return undefined;
    const encounter = await finder.call(
      this.dependencies.clinicalGateway,
      input.context,
      patientId,
      intent.idempotencyReference,
    );
    if (!encounter || encounter.id !== input.encounterId) return undefined;
    if (intent.status !== "SUCCEEDED") {
      try {
        await this.dependencies.writeIntentRepository.recordSuccess({
          intentId: intent.id,
          eventType: "CLINICAL_WRITE_RECONCILED",
          resourceType: "Encounter",
          resourceId: encounter.id,
          resourceVersion: encounter.version,
          correlationId: input.correlationId,
        });
      } catch {
        throw outcomeUnknown();
      }
    }
    return { encounter, replayed: true };
  }

  private async recordFailureOrThrow(
    intentId: string,
    input: { correlationId: string },
    code: string,
  ): Promise<void> {
    try {
      await this.dependencies.writeIntentRepository.recordFailure({
        intentId,
        errorCode: code,
        correlationId: input.correlationId,
      });
    } catch (error) {
      throw new AppError(
        503,
        "CLINICAL_AUDIT_UNAVAILABLE",
        "接诊完成审计暂时不可用，未完成接诊。",
        true,
        { cause: error },
      );
    }
  }

  private async markOutcomeUnknownBestEffort(
    intentId: string,
    input: { correlationId: string },
    error: unknown,
  ): Promise<void> {
    try {
      await this.dependencies.writeIntentRepository.markOutcomeUnknown({
        intentId,
        errorCode: failureCode(error),
        correlationId: input.correlationId,
      });
    } catch {
      // The durable PENDING intent remains eligible for scheduled reconciliation.
    }
  }
}
