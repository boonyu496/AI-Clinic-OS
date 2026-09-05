import { createHash } from "node:crypto";
import type {
  AllergyHistoryDto,
  AllergyRecordInput,
  AllergyVerificationInput,
  ClinicalActor,
  VitalSignInput,
} from "../domain/clinical-records.js";
import { isNoKnownAllergyCoding } from "../domain/clinical-records.js";
import { assertEffectiveTimeAllowed } from "../domain/clinical-records.js";
import { AppError } from "../errors.js";
import type { ClinicalAccessAuditRepository } from "../ports/clinical-access-audit-repository.js";
import type { ClinicalRecordGateway } from "../ports/clinical-record-gateway.js";
import type {
  ClinicalWriteEvent,
  ClinicalWriteIntent,
  ClinicalWriteIntentRepository,
  ClinicalWriteOperation,
} from "../ports/clinical-write-intent-repository.js";
import type { RequestContext } from "../domain/patient.js";

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function stablePayloadHash(value: unknown): string {
  return sha256(JSON.stringify(value));
}

function auditUnavailable(message: string): AppError {
  return new AppError(503, "CLINICAL_AUDIT_UNAVAILABLE", message, true);
}

function outcomeUnknown(): AppError {
  return new AppError(
    503,
    "CLINICAL_WRITE_OUTCOME_UNKNOWN",
    "临床写入结果暂时无法确认。请保留并继续使用原 Idempotency-Key 等待对账，不要更换键重试。",
    true,
  );
}

function ensureFreshIntent(intent: ClinicalWriteIntent): void {
  if (intent.status === "SUCCEEDED") return;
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
      "该幂等请求已有确定失败结果，未重复执行临床写入。",
      false,
    );
  }
}

function isUncertainProviderFailure(error: unknown): boolean {
  return (
    !(error instanceof AppError) ||
    error.statusCode >= 500 ||
    error.code === "CLINICAL_PLATFORM_ERROR" ||
    error.code === "CLINICAL_PLATFORM_UNAVAILABLE"
  );
}

export interface ClinicalRecordApplicationDependencies {
  gateway: ClinicalRecordGateway;
  accessAuditRepository: ClinicalAccessAuditRepository;
  writeIntentRepository: ClinicalWriteIntentRepository;
}

export class ClinicalRecordApplicationService {
  constructor(
    private readonly dependencies: ClinicalRecordApplicationDependencies,
  ) {}

  async readVitalSigns(input: {
    context: RequestContext;
    patientId: string;
    actor: ClinicalActor;
    correlationId: string;
  }) {
    await this.dependencies.gateway.assertPatientScope(
      input.context,
      input.patientId,
    );
    const items = await this.dependencies.gateway.listVitalSigns(
      input.context,
      input.patientId,
    );
    try {
      await this.dependencies.accessAuditRepository.recordRead({
        context: input.context,
        eventType: "VITAL_SIGNS_VIEWED",
        patientId: input.patientId,
        actorId: input.actor.id,
        actorRole: input.actor.role,
        correlationId: input.correlationId,
        resourceIds: items.map((item) => item.id),
      });
    } catch {
      throw auditUnavailable("生命体征读取审计暂时不可用，未返回患者数据。");
    }
    return items;
  }

  async readAllergies(input: {
    context: RequestContext;
    patientId: string;
    actor: ClinicalActor;
    correlationId: string;
  }): Promise<AllergyHistoryDto> {
    await this.dependencies.gateway.assertPatientScope(
      input.context,
      input.patientId,
    );
    const items = await this.dependencies.gateway.listAllergies(
      input.context,
      input.patientId,
    );
    try {
      await this.dependencies.accessAuditRepository.recordRead({
        context: input.context,
        eventType: "ALLERGY_HISTORY_VIEWED",
        patientId: input.patientId,
        actorId: input.actor.id,
        actorRole: input.actor.role,
        correlationId: input.correlationId,
        resourceIds: items.map((item) => item.id),
      });
    } catch {
      throw auditUnavailable("过敏史读取审计暂时不可用，未返回患者数据。");
    }
    return {
      establishment: items.length === 0 ? "NOT_ESTABLISHED" : "ESTABLISHED",
      items,
    };
  }

  async recordVitalSign(input: {
    context: RequestContext;
    encounterId: string;
    actor: ClinicalActor;
    correlationId: string;
    idempotencyKey: string;
    vitalSign: VitalSignInput;
  }) {
    try {
      assertEffectiveTimeAllowed(input.vitalSign.effectiveDateTime, new Date());
    } catch (error) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        error instanceof Error ? error.message : "生命体征测量时间不正确。",
        false,
      );
    }
    const encounter = await this.dependencies.gateway.assertEncounterScope(
      input.context,
      input.encounterId,
    );
    const operation: ClinicalWriteOperation = "VITAL_SIGN_RECORD";
    const intent = await this.beginWrite({
      ...input,
      operation,
      patientId: encounter.patientId,
      payload: input.vitalSign,
    });
    if (intent.status === "SUCCEEDED") {
      return this.readSuccessfulVitalReplay(
        input.context,
        encounter.patientId,
        intent,
      );
    }
    ensureFreshIntent(intent);

    return this.executeWrite(
      intent,
      input.correlationId,
      "VITAL_SIGN_RECORDED",
      () =>
        this.dependencies.gateway.createVitalSign({
          context: input.context,
          patientId: encounter.patientId,
          encounterId: input.encounterId,
          actor: input.actor,
          vitalSign: input.vitalSign,
          idempotencyReference: intent.idempotencyReference,
        }),
    );
  }

  async recordAllergy(input: {
    context: RequestContext;
    patientId: string;
    actor: ClinicalActor;
    correlationId: string;
    idempotencyKey: string;
    allergy: AllergyRecordInput;
  }) {
    await this.dependencies.gateway.assertPatientScope(
      input.context,
      input.patientId,
    );
    const existing = await this.dependencies.gateway.listAllergies(
      input.context,
      input.patientId,
    );
    if (
      !isNoKnownAllergyCoding(input.allergy.coding) &&
      existing.some(
        (item) =>
          item.noKnownAllergy &&
          item.clinicalStatus === "active" &&
          item.verificationStatus === "confirmed",
      )
    ) {
      throw new AppError(
        409,
        "ALLERGY_NKA_CONFLICT",
        "当前存在已确认的无已知过敏记录；必须先由具备 PHYSICIAN 资格的医生完成调和。",
        false,
      );
    }

    const intent = await this.beginWrite({
      ...input,
      operation: "ALLERGY_RECORD_UNCONFIRMED",
      payload: input.allergy,
    });
    if (intent.status === "SUCCEEDED") {
      return this.readSuccessfulAllergyReplay(
        input.context,
        input.patientId,
        intent,
      );
    }
    ensureFreshIntent(intent);
    return this.executeWrite(
      intent,
      input.correlationId,
      "ALLERGY_RECORDED_UNCONFIRMED",
      () =>
        this.dependencies.gateway.createAllergy({
          context: input.context,
          patientId: input.patientId,
          actor: input.actor,
          allergy: input.allergy,
          idempotencyReference: intent.idempotencyReference,
        }),
    );
  }

  async verifyAllergy(input: {
    context: RequestContext;
    patientId: string;
    allergyId: string;
    actor: ClinicalActor;
    correlationId: string;
    idempotencyKey: string;
    verification: AllergyVerificationInput;
  }) {
    await this.dependencies.gateway.assertPatientScope(
      input.context,
      input.patientId,
    );
    if (input.verification.action === "confirm-nka") {
      const existing = await this.dependencies.gateway.listAllergies(
        input.context,
        input.patientId,
      );
      const conflicting = existing.some(
        (item) =>
          item.id !== input.allergyId &&
          !item.noKnownAllergy &&
          item.clinicalStatus === "active" &&
          item.verificationStatus !== "refuted" &&
          item.verificationStatus !== "entered-in-error",
      );
      if (conflicting) {
        throw new AppError(
          409,
          "ALLERGY_NKA_CONFLICT",
          "仍存在 active 具体过敏记录，不能确认无已知过敏。",
          false,
        );
      }
    }

    const operation: ClinicalWriteOperation =
      input.verification.action === "confirm-nka"
        ? "ALLERGY_CONFIRM_NKA"
        : input.verification.action === "refute"
          ? "ALLERGY_REFUTE"
          : "ALLERGY_VERIFY";
    const eventType: ClinicalWriteEvent =
      operation === "ALLERGY_CONFIRM_NKA"
        ? "ALLERGY_NKA_CONFIRMED"
        : operation === "ALLERGY_REFUTE"
          ? "ALLERGY_REFUTED"
          : "ALLERGY_VERIFIED";
    const intent = await this.beginWrite({
      ...input,
      operation,
      payload: input.verification,
    });
    if (intent.status === "SUCCEEDED") {
      return this.readSuccessfulAllergyReplay(
        input.context,
        input.patientId,
        intent,
      );
    }
    ensureFreshIntent(intent);
    return this.executeWrite(intent, input.correlationId, eventType, () =>
      this.dependencies.gateway.verifyAllergy({
        context: input.context,
        patientId: input.patientId,
        allergyId: input.allergyId,
        actor: input.actor,
        verification: input.verification,
        idempotencyReference: intent.idempotencyReference,
      }),
    );
  }

  private async beginWrite(input: {
    context: RequestContext;
    operation: ClinicalWriteOperation;
    patientId: string;
    encounterId?: string;
    actor: ClinicalActor;
    correlationId: string;
    idempotencyKey: string;
    payload: unknown;
  }) {
    try {
      return await this.dependencies.writeIntentRepository.begin({
        context: input.context,
        operation: input.operation,
        patientId: input.patientId,
        ...(input.encounterId ? { encounterId: input.encounterId } : {}),
        actorId: input.actor.id,
        actorRole: input.actor.role,
        correlationId: input.correlationId,
        idempotencyKey: input.idempotencyKey,
        payloadHash: stablePayloadHash({
          operation: input.operation,
          context: input.context,
          patientId: input.patientId,
          encounterId: input.encounterId ?? null,
          actorId: input.actor.id,
          payload: input.payload,
        }),
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw auditUnavailable("临床写入审计暂时不可用，未执行临床写入。");
    }
  }

  private async executeWrite<T extends { id: string; version: string }>(
    intent: ClinicalWriteIntent,
    correlationId: string,
    eventType: ClinicalWriteEvent,
    operation: () => Promise<T>,
  ): Promise<T> {
    let result: T;
    try {
      result = await operation();
    } catch (error) {
      if (isUncertainProviderFailure(error)) {
        try {
          await this.dependencies.writeIntentRepository.markOutcomeUnknown({
            intentId: intent.id,
            errorCode:
              error instanceof AppError
                ? error.code
                : "CLINICAL_PLATFORM_ERROR",
            correlationId,
          });
        } catch {
          // The durable intent remains PENDING and is still safe for reconciliation.
        }
        throw outcomeUnknown();
      }
      try {
        await this.dependencies.writeIntentRepository.recordFailure({
          intentId: intent.id,
          errorCode:
            error instanceof AppError ? error.code : "CLINICAL_WRITE_FAILED",
          correlationId,
        });
      } catch {
        throw outcomeUnknown();
      }
      throw error;
    }

    try {
      await this.dependencies.writeIntentRepository.recordSuccess({
        intentId: intent.id,
        eventType,
        resourceType:
          eventType === "VITAL_SIGN_RECORDED"
            ? "Observation"
            : "AllergyIntolerance",
        resourceId: result.id,
        resourceVersion: result.version,
        correlationId,
      });
    } catch {
      try {
        await this.dependencies.writeIntentRepository.markOutcomeUnknown({
          intentId: intent.id,
          errorCode: "CLINICAL_AUDIT_UNAVAILABLE",
          correlationId,
        });
      } catch {
        // The original intent is durable and remains reconcilable.
      }
      throw outcomeUnknown();
    }
    return result;
  }

  private readSuccessfulVitalReplay(
    context: RequestContext,
    patientId: string,
    intent: ClinicalWriteIntent,
  ) {
    if (!intent.resourceId) throw outcomeUnknown();
    return this.dependencies.gateway.readVitalSign(
      context,
      patientId,
      intent.resourceId,
    );
  }

  private readSuccessfulAllergyReplay(
    context: RequestContext,
    patientId: string,
    intent: ClinicalWriteIntent,
  ) {
    if (!intent.resourceId) throw outcomeUnknown();
    return this.dependencies.gateway.readAllergy(
      context,
      patientId,
      intent.resourceId,
    );
  }
}
