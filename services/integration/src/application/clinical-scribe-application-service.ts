import { randomUUID } from "node:crypto";
import {
  canDeleteSessionAudio,
  ClinicalScribeDomainError,
  recordingExpiry,
  validateApprovedConsentMaterial,
  validateConsentAttestation,
  type ClinicalScribeSession,
  type RecordingConsentAttestation,
  type RecordingTransitionAction,
} from "../domain/clinical-scribe.js";
import type { RequestContext } from "../domain/patient.js";
import { AppError } from "../errors.js";
import type { ClinicalScribeAudioStorage } from "../ports/clinical-scribe-audio-storage.js";
import type { ClinicalScribeCaptureRepository } from "../ports/clinical-scribe-capture-repository.js";
import type { ClinicalScribeConsentMaterialProvider } from "../ports/clinical-scribe-consent-material.js";
import type { ProviderSecretCustody } from "../ports/provider-secret-custody.js";
import type {
  ClinicalScribeDoctorActor,
  ClinicalScribeRepository,
} from "../ports/clinical-scribe-repository.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";

export type ClinicalScribeCapability =
  | {
      state: "READY";
      mode: "NORMAL";
      manualDraftAllowed: true;
      material: {
        version: string;
        displayText: string;
        contentSha256: string;
        expiresAt?: string;
        syntheticTestOnly: boolean;
      };
    }
  | {
      state:
        | "UNAVAILABLE_CONSENT_MATERIAL"
        | "UNAVAILABLE_STORAGE"
        | "UNAVAILABLE_PROVIDER_SECRET";
      mode: "MANUAL_WORKFLOW_ONLY";
      manualDraftAllowed: true;
      material: null;
    };

interface ServiceDependencies {
  clinicalGateway: ClinicalGateway;
  repository?: ClinicalScribeRepository;
  consentMaterialProvider?: ClinicalScribeConsentMaterialProvider;
  audioStorage?: ClinicalScribeAudioStorage;
  captureRepository?: ClinicalScribeCaptureRepository;
  providerSecretCustody?: ProviderSecretCustody;
  now?: () => Date;
  newId?: () => string;
}

export interface ClinicalScribeRequestIdentity {
  context: RequestContext;
  encounterId: string;
  actor: ClinicalScribeDoctorActor;
  correlationId: string;
}

export interface StartClinicalScribeSessionInput extends ClinicalScribeRequestIdentity {
  idempotencyKey: string;
  consent: RecordingConsentAttestation;
}

export interface TransitionClinicalScribeInput extends ClinicalScribeRequestIdentity {
  sessionId: string;
  action: RecordingTransitionAction;
  expectedVersion: number;
  idempotencyKey: string;
}

export interface DeleteSessionAudioInput extends ClinicalScribeRequestIdentity {
  sessionId: string;
}

export interface UploadSessionAudioInput extends ClinicalScribeRequestIdentity {
  sessionId: string;
  idempotencyKey: string;
  bytes: Uint8Array;
  contentType: string;
  fileName: string;
}

export interface DeleteExpiredClinicalScribeSessionsInput {
  correlationId: string;
  limit?: number;
}

function domainError(error: unknown): AppError {
  if (!(error instanceof ClinicalScribeDomainError)) {
    return error instanceof AppError
      ? error
      : new AppError(
          503,
          "CLINICAL_SCRIBE_DEPENDENCY_UNAVAILABLE",
          "录音服务依赖暂不可用。",
          true,
          { cause: error },
        );
  }
  const statusCode =
    error.code === "RECORDING_TRANSITION_NOT_ALLOWED" ||
    error.code === "AUDIO_DELETION_NOT_ALLOWED"
      ? 409
      : error.code === "AUDIO_ALREADY_DELETED"
        ? 410
        : 422;
  return new AppError(statusCode, error.code, error.message, false, {
    cause: error,
  });
}

export class ClinicalScribeApplicationService {
  private readonly now: () => Date;
  private readonly newId: () => string;

  constructor(private readonly dependencies: ServiceDependencies) {
    this.now = dependencies.now ?? (() => new Date());
    this.newId = dependencies.newId ?? randomUUID;
  }

  private repository(): ClinicalScribeRepository {
    if (!this.dependencies.repository) {
      throw new AppError(
        503,
        "CLINICAL_SCRIBE_REPOSITORY_UNCONFIGURED",
        "录音会话仓储尚未配置。",
        false,
      );
    }
    return this.dependencies.repository;
  }

  private storage(): ClinicalScribeAudioStorage {
    if (!this.dependencies.audioStorage) {
      throw new AppError(
        503,
        "CLINICAL_SCRIBE_STORAGE_UNCONFIGURED",
        "录音加密存储尚未配置。",
        false,
      );
    }
    return this.dependencies.audioStorage;
  }

  async getCapability(input: {
    context: RequestContext;
    encounterId: string;
  }): Promise<ClinicalScribeCapability> {
    await this.dependencies.clinicalGateway.getEncounter(
      input.context,
      input.encounterId,
    );
    if (this.dependencies.providerSecretCustody) {
      const asrConfigured =
        await this.dependencies.providerSecretCustody.hasConfiguredSecret(
          input.context,
          "ASR_TRANSCRIPTION",
        );
      if (!asrConfigured) {
        return {
          state: "UNAVAILABLE_PROVIDER_SECRET",
          mode: "MANUAL_WORKFLOW_ONLY",
          manualDraftAllowed: true,
          material: null,
        };
      }
    }
    const material = await this.dependencies.consentMaterialProvider
      ?.getApprovedMaterial(input.context)
      .catch(() => undefined);
    if (!material) {
      return {
        state: "UNAVAILABLE_CONSENT_MATERIAL",
        mode: "MANUAL_WORKFLOW_ONLY",
        manualDraftAllowed: true,
        material: null,
      };
    }
    let validated;
    try {
      validated = validateApprovedConsentMaterial(material, this.now());
    } catch {
      return {
        state: "UNAVAILABLE_CONSENT_MATERIAL",
        mode: "MANUAL_WORKFLOW_ONLY",
        manualDraftAllowed: true,
        material: null,
      };
    }
    try {
      if (!this.dependencies.audioStorage) {
        return {
          state: "UNAVAILABLE_STORAGE",
          mode: "MANUAL_WORKFLOW_ONLY",
          manualDraftAllowed: true,
          material: null,
        };
      }
      await this.dependencies.audioStorage.checkReady();
    } catch {
      return {
        state: "UNAVAILABLE_STORAGE",
        mode: "MANUAL_WORKFLOW_ONLY",
        manualDraftAllowed: true,
        material: null,
      };
    }
    return {
      state: "READY",
      mode: "NORMAL",
      manualDraftAllowed: true,
      material: {
        version: validated.version,
        displayText: validated.displayText,
        contentSha256: validated.contentSha256,
        ...(validated.expiresAt ? { expiresAt: validated.expiresAt } : {}),
        syntheticTestOnly: validated.syntheticTestOnly,
      },
    };
  }

  async startSession(
    input: StartClinicalScribeSessionInput,
  ): Promise<{ session: ClinicalScribeSession; replayed: boolean }> {
    const now = this.now();
    if (this.dependencies.providerSecretCustody) {
      const asrConfigured =
        await this.dependencies.providerSecretCustody.hasConfiguredSecret(
          input.context,
          "ASR_TRANSCRIPTION",
        );
      if (!asrConfigured) {
        throw new AppError(
          503,
          "CLINICAL_SCRIBE_PROVIDER_SECRET_UNCONFIGURED",
          "转写密钥尚未在管理员后台配置，录音保持关闭。请继续手工病历。",
          false,
        );
      }
    }
    const material = await this.dependencies.consentMaterialProvider
      ?.getApprovedMaterial(input.context)
      .catch(() => undefined);
    if (!material) {
      throw new AppError(
        503,
        "CLINICAL_SCRIBE_CONSENT_MATERIAL_UNAVAILABLE",
        "尚未配置经批准的录音同意文本，录音保持关闭。",
        false,
      );
    }
    let consent;
    try {
      const approved = validateApprovedConsentMaterial(material, now);
      consent = validateConsentAttestation(input.consent, approved, now);
    } catch (error) {
      throw domainError(error);
    }
    const repository = this.repository();
    const storage = this.storage();
    const replay = await repository.findStartReplay(input);
    if (replay) return { session: replay, replayed: true };
    const encounter = await this.dependencies.clinicalGateway.getEncounter(
      input.context,
      input.encounterId,
    );
    const sessionId = this.newId();
    const expiresAt = recordingExpiry(now);
    const container = await storage
      .createEncryptedSessionContainer({
        context: input.context,
        encounterId: input.encounterId,
        sessionId,
        expiresAt,
      })
      .catch((error) => {
        throw domainError(error);
      });
    try {
      const created = await repository.createSession({
        context: input.context,
        encounterId: input.encounterId,
        patientId: encounter.patientId,
        actor: input.actor,
        correlationId: input.correlationId,
        idempotencyKey: input.idempotencyKey,
        sessionId,
        storageObjectRef: container.storageObjectRef,
        consent,
        startedAt: now.toISOString(),
        expiresAt,
      });
      if (created.replayed) {
        await this.deleteContainer(input, {
          ...created.session,
          id: sessionId,
          storageObjectRef: container.storageObjectRef,
        });
      }
      return created;
    } catch (error) {
      try {
        await storage.deleteSessionContainer({
          context: input.context,
          encounterId: input.encounterId,
          sessionId,
          storageObjectRef: container.storageObjectRef,
        });
      } catch (cleanupError) {
        throw new AppError(
          503,
          "CLINICAL_SCRIBE_START_RECONCILIATION_REQUIRED",
          "录音会话未建立，但加密存储清理失败，已要求人工处置。",
          true,
          { cause: cleanupError },
        );
      }
      throw domainError(error);
    }
  }

  async readSessionHistory(
    input: ClinicalScribeRequestIdentity,
  ): Promise<ClinicalScribeSession[]> {
    const encounter = await this.dependencies.clinicalGateway.getEncounter(
      input.context,
      input.encounterId,
    );
    const sessions = await this.repository().readSessionHistory(input);
    if (sessions.some((session) => session.patientId !== encounter.patientId))
      throw new AppError(
        404,
        "CLINICAL_SCRIBE_SESSION_NOT_FOUND",
        "未找到当前录音会话。",
        false,
      );
    return sessions;
  }

  async readCurrentSession(
    input: ClinicalScribeRequestIdentity,
  ): Promise<ClinicalScribeSession | undefined> {
    const encounter = await this.dependencies.clinicalGateway.getEncounter(
      input.context,
      input.encounterId,
    );
    const session = await this.repository().readCurrentSession(input);
    if (session && session.patientId !== encounter.patientId) {
      throw new AppError(
        404,
        "CLINICAL_SCRIBE_SESSION_NOT_FOUND",
        "未找到当前录音会话。",
        false,
      );
    }
    return session;
  }

  async uploadSessionAudio(
    input: UploadSessionAudioInput,
  ): Promise<{ replayed: boolean }> {
    const session = await this.readCurrentSession(input);
    if (!session || session.id !== input.sessionId) {
      throw new AppError(
        404,
        "CLINICAL_SCRIBE_SESSION_NOT_FOUND",
        "未找到当前录音会话。",
        false,
      );
    }
    if (session.status !== "STOPPED") {
      throw new AppError(
        409,
        "CLINICAL_SCRIBE_SESSION_NOT_STOPPED",
        "停止录音后才能上传音频。",
        false,
      );
    }
    try {
      return await this.storage().writeSessionAudio({
        context: input.context,
        encounterId: input.encounterId,
        sessionId: input.sessionId,
        storageObjectRef: session.storageObjectRef,
        actor: input.actor,
        correlationId: input.correlationId,
        idempotencyKey: input.idempotencyKey,
        bytes: input.bytes,
        contentType: input.contentType,
        fileName: input.fileName,
      });
    } catch (error) {
      throw domainError(error);
    }
  }

  async transitionSession(
    input: TransitionClinicalScribeInput,
  ): Promise<{ session: ClinicalScribeSession; replayed: boolean }> {
    await this.dependencies.clinicalGateway.getEncounter(
      input.context,
      input.encounterId,
    );
    let transitioned;
    try {
      transitioned = await this.repository().transitionSession({
        ...input,
        occurredAt: this.now().toISOString(),
      });
    } catch (error) {
      throw domainError(error);
    }
    if (
      transitioned.session.status !== "CONSENT_WITHDRAWN" ||
      transitioned.session.storageState === "DELETED"
    ) {
      return transitioned;
    }
    try {
      await this.deleteContainer(input, transitioned.session);
      const session = await this.repository().updateStorageState({
        context: input.context,
        encounterId: input.encounterId,
        sessionId: input.sessionId,
        actor: input.actor,
        correlationId: input.correlationId,
        state: "DELETED",
        occurredAt: this.now().toISOString(),
      });
      return { session, replayed: transitioned.replayed };
    } catch (error) {
      await this.repository().updateStorageState({
        context: input.context,
        encounterId: input.encounterId,
        sessionId: input.sessionId,
        actor: input.actor,
        correlationId: input.correlationId,
        state: "DELETION_PENDING",
        failureCode: "CLINICAL_SCRIBE_STORAGE_DELETE_FAILED",
        occurredAt: this.now().toISOString(),
      });
      throw new AppError(
        503,
        "CLINICAL_SCRIBE_DELETION_PENDING",
        "同意已撤回，录音不可再使用；存储删除待人工处置。",
        true,
        { cause: error },
      );
    }
  }

  async deleteExpiredSessions(
    input: DeleteExpiredClinicalScribeSessionsInput,
  ): Promise<{ claimed: number; deleted: number; pending: number }> {
    const repository = this.repository();
    const storage = this.storage();
    const captureRepository = this.dependencies.captureRepository;
    if (!captureRepository) {
      throw new AppError(
        503,
        "CLINICAL_SCRIBE_RETENTION_UNCONFIGURED",
        "录音分片保留清理尚未配置。",
        true,
      );
    }
    const occurredAt = this.now().toISOString();
    const limit = Math.max(1, Math.min(input.limit ?? 50, 100));
    const actor = { id: "clinical-scribe-retention", role: "SYSTEM" as const };
    const claimed = await repository.claimExpiredSessions({
      actor,
      correlationId: input.correlationId,
      occurredAt,
      limit,
    });
    let deleted = 0;
    let pending = 0;
    for (const session of claimed) {
      const scopedInput = {
        context: { tenantId: session.tenantId, clinicId: session.clinicId },
        encounterId: session.encounterId,
        sessionId: session.id,
        actor,
        correlationId: input.correlationId,
        occurredAt,
      };
      try {
        await captureRepository.expireSessionChunks({
          context: scopedInput.context,
          actor,
          doctorId: session.actorId,
          correlationId: input.correlationId,
          encounterId: session.encounterId,
          sessionId: session.id,
          occurredAt,
        });
        await storage.deleteSessionContainer({
          context: scopedInput.context,
          encounterId: session.encounterId,
          sessionId: session.id,
          storageObjectRef: session.storageObjectRef,
        });
        await repository.updateStorageState({
          ...scopedInput,
          state: "DELETED",
        });
        deleted += 1;
      } catch {
        pending += 1;
        try {
          await repository.updateStorageState({
            ...scopedInput,
            state: "DELETION_PENDING",
            failureCode: "CLINICAL_SCRIBE_RETENTION_DELETE_FAILED",
          });
        } catch {
          // The claimed DELETION_PENDING row remains discoverable for reconciliation.
        }
      }
    }
    return { claimed: claimed.length, deleted, pending };
  }

  async deleteSessionAudio(
    input: DeleteSessionAudioInput,
  ): Promise<ClinicalScribeSession> {
    await this.dependencies.clinicalGateway.getEncounter(
      input.context,
      input.encounterId,
    );
    const session = await this.readCurrentSession(input);
    if (!session || session.id !== input.sessionId) {
      throw new AppError(
        404,
        "CLINICAL_SCRIBE_SESSION_NOT_FOUND",
        "未找到指定的录音会话。",
        false,
      );
    }
    if (session.storageState === "DELETED") {
      return session;
    }
    const check = canDeleteSessionAudio(session);
    if (!check.allowed) {
      throw new AppError(
        409,
        "AUDIO_DELETION_NOT_ALLOWED",
        check.reason ?? "当前录音会话状态不允许删除音频。",
        false,
      );
    }
    try {
      await this.deleteContainer(input, session);
      return await this.repository().updateStorageState({
        context: input.context,
        encounterId: input.encounterId,
        sessionId: input.sessionId,
        actor: input.actor,
        correlationId: input.correlationId,
        state: "DELETED",
        occurredAt: this.now().toISOString(),
      });
    } catch (error) {
      await this.repository().updateStorageState({
        context: input.context,
        encounterId: input.encounterId,
        sessionId: input.sessionId,
        actor: input.actor,
        correlationId: input.correlationId,
        state: "DELETION_PENDING",
        failureCode: "CLINICAL_SCRIBE_STORAGE_DELETE_FAILED",
        occurredAt: this.now().toISOString(),
      });
      throw new AppError(
        503,
        "CLINICAL_SCRIBE_STORAGE_DELETE_FAILED",
        "录音存储删除失败，已进入人工处置。",
        true,
        { cause: error },
      );
    }
  }

  private async deleteContainer(
    input: Pick<ClinicalScribeRequestIdentity, "context" | "encounterId">,
    session: Pick<ClinicalScribeSession, "id" | "storageObjectRef">,
  ): Promise<void> {
    await this.storage().deleteSessionContainer({
      context: input.context,
      encounterId: input.encounterId,
      sessionId: session.id,
      storageObjectRef: session.storageObjectRef,
    });
  }
}
