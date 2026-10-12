import { createHash } from "node:crypto";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import type { DiagnosisCatalogFormalService } from "./diagnosis-catalog-formal-service.js";
import { hashCanonicalJson } from "../domain/canonical-json-hash.js";
import {
  clinicalHistoryResourceIds,
  conditionRecordInputSchema,
  projectClinicalHistory,
  type ClinicalHistoryView,
  type ConditionRecordInput,
  type ConditionDto,
} from "../domain/clinical-history.js";
import type {
  AllergyCorrectionInput,
  AllergyDto,
  AllergyHistoryDto,
  AllergyRecordInput,
  AllergyVerificationInput,
  ClinicalActor,
  SafetyFactCode,
  VitalSignCorrectionInput,
  VitalSignInput,
} from "../domain/clinical-records.js";
import { isNoKnownAllergyCoding } from "../domain/clinical-records.js";
import { assertEffectiveTimeAllowed } from "../domain/clinical-records.js";
import type { SafetyObservationDto } from "../domain/safety-fact-snapshot.js";
import { AppError } from "../errors.js";
import {
  toClinicMedicalProfileView,
  unconfiguredClinicMedicalProfileView,
} from "../domain/clinic-medical-profile.js";
import { assertDiagnosisCodingAllowed } from "../domain/diagnosis-code-catalog.js";
import type { ClinicalAccessAuditRepository } from "../ports/clinical-access-audit-repository.js";
import type { ClinicMedicalProfileRepository } from "../ports/clinic-medical-profile-repository.js";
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
  clinicMedicalProfileRepository?: ClinicMedicalProfileRepository;
  diagnosisCatalogFormalService?: DiagnosisCatalogFormalService;
}

export class ClinicalRecordApplicationService {
  constructor(
    private readonly dependencies: ClinicalRecordApplicationDependencies,
  ) {}

  async readVitalSigns(input: {
    context: RequestContext;
    patientId: string;
    careEncounterId: string;
    actor: ClinicalActor;
    correlationId: string;
  }) {
    await this.dependencies.gateway.assertCareRelationship(
      input.context,
      input.careEncounterId,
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
        encounterId: input.careEncounterId,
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
    careEncounterId: string;
    actor: ClinicalActor;
    correlationId: string;
  }): Promise<AllergyHistoryDto> {
    await this.dependencies.gateway.assertCareRelationship(
      input.context,
      input.careEncounterId,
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
        encounterId: input.careEncounterId,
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

  async readClinicalHistory(input: {
    context: RequestContext;
    encounterId: string;
    actor: ClinicalActor;
    correlationId: string;
  }): Promise<ClinicalHistoryView> {
    const encounter = await this.dependencies.gateway.assertEncounterScope(
      input.context,
      input.encounterId,
    );
    const [vitalSigns, allergies, conditions] = await Promise.all([
      this.loadHistorySection(() =>
        this.dependencies.gateway.listVitalSigns(
          input.context,
          encounter.patientId,
        ),
      ),
      this.loadHistorySection(() =>
        this.dependencies.gateway.listAllergies(
          input.context,
          encounter.patientId,
        ),
      ),
      this.loadHistorySection(() =>
        this.dependencies.gateway.listConditions(
          input.context,
          encounter.patientId,
        ),
      ),
    ]);
    const view = projectClinicalHistory({
      patientId: encounter.patientId,
      encounterId: input.encounterId,
      allergies,
      conditions,
      vitalSigns,
    });
    if (view.overallAvailability === "NOT_AVAILABLE") {
      throw new AppError(
        503,
        "CLINICAL_PLATFORM_UNAVAILABLE",
        "临床历史来源暂时不可用，未返回患者数据。",
        true,
      );
    }
    try {
      await this.dependencies.accessAuditRepository.recordRead({
        context: input.context,
        eventType: "CLINICAL_HISTORY_VIEWED",
        patientId: encounter.patientId,
        encounterId: input.encounterId,
        actorId: input.actor.id,
        actorRole: input.actor.role,
        correlationId: input.correlationId,
        resourceIds: clinicalHistoryResourceIds(view),
      });
    } catch {
      throw auditUnavailable("临床历史读取审计暂时不可用，未返回患者数据。");
    }
    return view;
  }

  private async loadHistorySection<T>(
    load: () => Promise<T[]>,
  ): Promise<{ items: T[]; unavailable?: boolean | undefined }> {
    try {
      return { items: await load() };
    } catch (error) {
      if (error instanceof AppError && error.statusCode < 500) {
        throw error;
      }
      return { items: [], unavailable: true };
    }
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

  async confirmCondition(input: {
    context: RequestContext;
    encounterId: string;
    actor: ClinicalActor;
    correlationId: string;
    idempotencyKey: string;
    condition: ConditionRecordInput;
    principal?: AuthenticatedPrincipal;
  }): Promise<ConditionDto> {
    if (input.actor.role !== "DOCTOR") {
      throw new AppError(
        403,
        "PERMISSION_DENIED",
        "只有具备医师资格的医生可以确认并签署诊断。",
        false,
      );
    }
    // Unsupported catalog provenance must fail, never fall back to legacy coding.
    const condition = conditionRecordInputSchema.parse(input.condition);
    const medicalProfile = this.dependencies.clinicMedicalProfileRepository
      ? toClinicMedicalProfileView(
          await this.dependencies.clinicMedicalProfileRepository.find(
            input.context,
          ),
        )
      : unconfiguredClinicMedicalProfileView;
    if (condition.catalogSelection) {
      const service = this.dependencies.diagnosisCatalogFormalService;
      if (!service)
        throw new AppError(
          503,
          "DIAGNOSIS_CATALOG_UNCONFIGURED",
          "正式诊断目录尚未配置。",
        );
      if (!input.principal || input.principal.id !== input.actor.id)
        throw new AppError(403, "PERMISSION_DENIED", "缺少可信医师身份。");
      await service.assertSelection(
        input.principal,
        input.context,
        input.correlationId,
        condition.catalogSelection,
        condition.code,
        input.actor.practitionerRoleReference,
      );
    } else
      for (const coding of condition.code) {
        assertDiagnosisCodingAllowed({
          view: medicalProfile,
          system: coding.system,
          code: coding.code,
        });
      }
    const encounter = await this.dependencies.gateway.assertEncounterScope(
      input.context,
      input.encounterId,
    );
    const operation: ClinicalWriteOperation = "CONDITION_CONFIRM";
    const intent = await this.beginWrite({
      ...input,
      operation,
      patientId: encounter.patientId,
      payload: condition,
    });
    if (intent.status === "SUCCEEDED") {
      return this.readSuccessfulConditionReplay(
        input,
        encounter.patientId,
        intent,
      );
    }
    ensureFreshIntent(intent);

    if (condition.catalogSelection) {
      // Encounter/intent I/O may outlive the first admission check. Recheck immediately
      // before FHIR; a revoked/expired receipt is a definite no-write failure.
      try {
        await this.dependencies.diagnosisCatalogFormalService!.assertSelection(
          input.principal!,
          input.context,
          input.correlationId,
          condition.catalogSelection,
          condition.code,
          input.actor.practitionerRoleReference,
        );
      } catch (error) {
        try {
          await this.dependencies.writeIntentRepository.recordFailure({
            intentId: intent.id,
            errorCode:
              error instanceof AppError
                ? error.code
                : "DIAGNOSIS_CATALOG_UNAVAILABLE",
            correlationId: input.correlationId,
          });
        } catch {
          throw outcomeUnknown();
        }
        throw error;
      }
    }

    return this.executeWrite(
      intent,
      input.correlationId,
      "CONDITION_CONFIRMED",
      () =>
        this.dependencies.gateway.createCondition({
          context: input.context,
          patientId: encounter.patientId,
          actor: input.actor,
          condition: {
            ...condition,
            encounterId: input.encounterId,
          },
          idempotencyReference: intent.idempotencyReference,
        }),
    );
  }

  async confirmSafetyFacts(input: {
    context: RequestContext;
    encounterId: string;
    actor: ClinicalActor;
    correlationId: string;
    idempotencyKey: string;
    facts: readonly SafetyFactCode[];
    noKnownAllergy?: boolean | undefined;
    effectiveDateTime?: string | undefined;
  }): Promise<{
    observations: SafetyObservationDto[];
    allergy?: AllergyDto;
  }> {
    if (input.actor.role !== "DOCTOR") {
      throw new AppError(
        403,
        "PERMISSION_DENIED",
        "只有具备医师资格的医生可以确认并签署接诊安全事实。",
        false,
      );
    }
    const encounter = await this.dependencies.gateway.assertEncounterScope(
      input.context,
      input.encounterId,
    );
    let allergyResult: AllergyDto | undefined;
    if (input.noKnownAllergy) {
      allergyResult = await this.dependencies.gateway.confirmNoKnownAllergy({
        context: input.context,
        patientId: encounter.patientId,
        actor: input.actor,
        idempotencyReference: `${input.idempotencyKey}-nka`,
      });
    }
    const observations: SafetyObservationDto[] = [];
    for (const fact of input.facts) {
      const obs = await this.dependencies.gateway.createSafetyObservation({
        context: input.context,
        patientId: encounter.patientId,
        encounterId: input.encounterId,
        actor: input.actor,
        fact,
        idempotencyReference: `${input.idempotencyKey}-${fact}`,
        ...(input.effectiveDateTime
          ? { effectiveDateTime: input.effectiveDateTime }
          : {}),
      });
      observations.push(obs);
    }
    return {
      observations,
      ...(allergyResult ? { allergy: allergyResult } : {}),
    };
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

  async correctVitalSign(input: {
    context: RequestContext;
    patientId: string;
    observationId: string;
    careEncounterId: string;
    expectedVersion: string;
    actor: ClinicalActor;
    correlationId: string;
    idempotencyKey: string;
    correction: VitalSignCorrectionInput;
  }) {
    await this.dependencies.gateway.assertCareRelationship(
      input.context,
      input.careEncounterId,
      input.patientId,
    );
    const current = await this.dependencies.gateway.readVitalSign(
      input.context,
      input.patientId,
      input.observationId,
    );
    if (current.status === "entered-in-error") {
      throw new AppError(
        409,
        "CLINICAL_STATE_CONFLICT",
        "该生命体征记录已作废，不能再次更正。",
        false,
      );
    }
    if (current.version !== input.expectedVersion) {
      throw new AppError(
        409,
        "CLINICAL_VERSION_CONFLICT",
        "生命体征记录已被更新，请刷新后再处理。",
        false,
      );
    }

    const previousVersion = current.version;
    const previousResourceHash = sha256(JSON.stringify(current));
    const reasonCode = input.correction.reasonCode;
    const reasonTextHash = input.correction.reasonText
      ? sha256(input.correction.reasonText)
      : undefined;

    const intent = await this.beginWrite({
      context: input.context,
      operation: "VITAL_SIGN_CORRECT",
      patientId: input.patientId,
      encounterId: input.careEncounterId,
      actor: input.actor,
      correlationId: input.correlationId,
      idempotencyKey: input.idempotencyKey,
      previousVersion,
      previousResourceHash,
      reasonCode,
      ...(reasonTextHash ? { reasonTextHash } : {}),
      payload: {
        observationId: input.observationId,
        careEncounterId: input.careEncounterId,
        expectedVersion: input.expectedVersion,
        correction: input.correction,
      },
    });
    if (intent.status === "SUCCEEDED") {
      return this.readSuccessfulVitalReplay(
        input.context,
        input.patientId,
        intent,
      );
    }
    ensureFreshIntent(intent);
    return this.executeWrite(
      intent,
      input.correlationId,
      "VITAL_SIGN_CORRECTED",
      () =>
        this.dependencies.gateway.correctVitalSign({
          context: input.context,
          patientId: input.patientId,
          observationId: input.observationId,
          careEncounterId: input.careEncounterId,
          actor: input.actor,
          correction: input.correction,
          idempotencyReference: intent.idempotencyReference,
          expectedVersion: input.expectedVersion,
        }),
      {
        previousVersion,
        previousResourceHash,
        reasonCode,
        ...(reasonTextHash ? { reasonTextHash } : {}),
      },
    );
  }

  async correctAllergy(input: {
    context: RequestContext;
    patientId: string;
    allergyId: string;
    careEncounterId: string;
    expectedVersion: string;
    actor: ClinicalActor;
    correlationId: string;
    idempotencyKey: string;
    correction: AllergyCorrectionInput;
  }) {
    await this.dependencies.gateway.assertCareRelationship(
      input.context,
      input.careEncounterId,
      input.patientId,
    );
    const current = await this.dependencies.gateway.readAllergy(
      input.context,
      input.patientId,
      input.allergyId,
    );
    if (current.verificationStatus === "entered-in-error") {
      throw new AppError(
        409,
        "CLINICAL_STATE_CONFLICT",
        "该过敏记录已作废，不能再次更正。",
        false,
      );
    }
    if (current.version !== input.expectedVersion) {
      throw new AppError(
        409,
        "CLINICAL_VERSION_CONFLICT",
        "过敏记录已被更新，请刷新后再处理。",
        false,
      );
    }
    const isDoctor = input.actor.role === "DOCTOR";
    if (!isDoctor) {
      const isConfirmedOrRefuted =
        current.verificationStatus === "confirmed" ||
        current.verificationStatus === "refuted";
      const isNka = current.noKnownAllergy;
      if (isConfirmedOrRefuted || isNka) {
        throw new AppError(
          403,
          "CLINICAL_INSUFFICIENT_QUALIFICATION",
          "护士仅允许更正待确认(unconfirmed)过敏史，已确认、已否定或无已知过敏记录须由具备医师资格的操作者更正。",
          false,
        );
      }
    }

    const previousVersion = current.version;
    const previousResourceHash = sha256(JSON.stringify(current));
    const reasonCode = input.correction.reasonCode;
    const reasonTextHash = input.correction.reasonText
      ? sha256(input.correction.reasonText)
      : undefined;

    const intent = await this.beginWrite({
      context: input.context,
      operation: "ALLERGY_CORRECT",
      patientId: input.patientId,
      encounterId: input.careEncounterId,
      actor: input.actor,
      correlationId: input.correlationId,
      idempotencyKey: input.idempotencyKey,
      previousVersion,
      previousResourceHash,
      reasonCode,
      ...(reasonTextHash ? { reasonTextHash } : {}),
      payload: {
        allergyId: input.allergyId,
        careEncounterId: input.careEncounterId,
        expectedVersion: input.expectedVersion,
        correction: input.correction,
      },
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
      "ALLERGY_CORRECTED",
      () =>
        this.dependencies.gateway.correctAllergy({
          context: input.context,
          patientId: input.patientId,
          allergyId: input.allergyId,
          careEncounterId: input.careEncounterId,
          actor: input.actor,
          correction: input.correction,
          idempotencyReference: intent.idempotencyReference,
          expectedVersion: input.expectedVersion,
        }),
      {
        previousVersion,
        previousResourceHash,
        reasonCode,
        ...(reasonTextHash ? { reasonTextHash } : {}),
      },
    );
  }

  private async beginWrite(input: {
    context: RequestContext;
    operation: ClinicalWriteOperation;
    patientId: string;
    encounterId?: string | undefined;
    actor: ClinicalActor;
    correlationId: string;
    idempotencyKey: string;
    payload: unknown;
    previousVersion?: string | undefined;
    previousResourceHash?: string | undefined;
    reasonCode?: string | undefined;
    reasonTextHash?: string | undefined;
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
        ...(input.previousVersion !== undefined
          ? { previousVersion: input.previousVersion }
          : {}),
        ...(input.previousResourceHash !== undefined
          ? { previousResourceHash: input.previousResourceHash }
          : {}),
        ...(input.reasonCode !== undefined
          ? { reasonCode: input.reasonCode }
          : {}),
        ...(input.reasonTextHash !== undefined
          ? { reasonTextHash: input.reasonTextHash }
          : {}),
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
    metadata?: {
      previousVersion?: string | undefined;
      previousResourceHash?: string | undefined;
      reasonCode?: string | undefined;
      reasonTextHash?: string | undefined;
    },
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
          eventType === "VITAL_SIGN_RECORDED" ||
          eventType === "VITAL_SIGN_CORRECTED"
            ? "Observation"
            : eventType === "CONDITION_CONFIRMED"
              ? "Condition"
              : "AllergyIntolerance",
        resourceId: result.id,
        resourceVersion: result.version,
        correlationId,
        ...(metadata?.previousVersion
          ? { previousVersion: metadata.previousVersion }
          : {}),
        ...(metadata?.previousResourceHash
          ? { previousResourceHash: metadata.previousResourceHash }
          : {}),
        ...(metadata?.reasonCode ? { reasonCode: metadata.reasonCode } : {}),
        ...(metadata?.reasonTextHash
          ? { reasonTextHash: metadata.reasonTextHash }
          : {}),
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

  private async readSuccessfulConditionReplay(
    input: {
      context: RequestContext;
      encounterId: string;
      actor: ClinicalActor;
      correlationId: string;
      condition: ConditionRecordInput;
    },
    patientId: string,
    intent: ClinicalWriteIntent,
  ): Promise<ConditionDto> {
    const unavailable = () =>
      new AppError(
        503,
        "CLINICAL_WRITE_REPLAY_UNAVAILABLE",
        "原诊断确认已成功，但结果目前无法核实。请保留原操作键核对原记录，不要重新签署。",
        true,
      );
    if (
      intent.resourceType !== "Condition" ||
      !intent.resourceId ||
      !intent.resourceVersion ||
      !intent.idempotencyReference
    )
      throw unavailable();
    let item: ConditionDto | undefined;
    try {
      item =
        await this.dependencies.gateway.findConditionByIdempotencyReference(
          input.context,
          patientId,
          input.encounterId,
          intent.idempotencyReference,
        );
    } catch {
      // A succeeded intent stays succeeded; a failed read never authorizes a write.
      throw unavailable();
    }
    const codingKeys = (codes: readonly { system: string; code: string }[]) =>
      codes
        .map((coding) => JSON.stringify([coding.system, coding.code]))
        .sort();
    if (
      !item ||
      item.id !== intent.resourceId ||
      item.version !== intent.resourceVersion ||
      item.encounterId !== input.encounterId ||
      item.verificationStatus !== "confirmed" ||
      item.clinicalStatus !== input.condition.clinicalStatus ||
      !Array.isArray(item.code) ||
      (input.condition.catalogSelection &&
        (hashCanonicalJson(item.catalogSelection ?? null) !==
          hashCanonicalJson(input.condition.catalogSelection) ||
          item.code.some(
            (c) =>
              c.version !== input.condition.catalogSelection?.datasetVersion ||
              c.display !== input.condition.code[0]?.display,
          ))) ||
      JSON.stringify(codingKeys(item.code)) !==
        JSON.stringify(codingKeys(input.condition.code))
    )
      throw unavailable();
    try {
      await this.dependencies.accessAuditRepository.recordRead({
        context: input.context,
        eventType: "CLINICAL_HISTORY_VIEWED",
        patientId,
        encounterId: input.encounterId,
        actorId: input.actor.id,
        actorRole: input.actor.role,
        correlationId: input.correlationId,
        resourceIds: [`Condition/${item.id}`],
      });
    } catch {
      throw auditUnavailable("原诊断结果读取审计暂时不可用，未返回患者数据。");
    }
    return item;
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
