import { createHash, randomUUID } from "node:crypto";
import { RuntimeLockedAsrBatchTranscriptionProvider } from "../adapters/asr/runtime-locked-asr-batch-transcription-provider.js";
import { ValidatedAsrBatchTranscriptionProvider } from "../adapters/asr/validated-asr-batch-transcription-provider.js";
import { RuntimeLockedScribeNoteDraftGenerator } from "../adapters/scribe/runtime-locked-scribe-note-draft-generator.js";
import type { ClinicalScribeSession } from "../domain/clinical-scribe.js";
import {
  ClinicalScribeTranscriptDomainError,
  createTranscriptFromAsrResult,
  labelTranscriptSpeaker,
  reviseTranscriptSpan,
  validateScribeNoteDraftCandidate,
  type SpeakerLabel,
  type ScribeTranscript,
} from "../domain/clinical-scribe-transcript.js";
import type { RequestContext } from "../domain/patient.js";
import { AppError } from "../errors.js";
import {
  AsrBatchTranscriptionError,
  type AsrBatchTranscriptionProvider,
} from "../ports/asr-batch-transcription-provider.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type {
  ClinicalScribeDoctorActor,
  ClinicalScribeRepository,
} from "../ports/clinical-scribe-repository.js";
import type { ClinicalScribeTranscriptRepository } from "../ports/clinical-scribe-transcript-repository.js";
import type { ClinicalScribeAudioStorage } from "../ports/clinical-scribe-audio-storage.js";
import type { ScribeWorkingNoteDraft } from "../ports/clinical-scribe-transcript-repository.js";
import {
  ScribeNoteDraftGeneratorError,
  type ScribeNoteDraftGenerator,
} from "../ports/scribe-note-draft-generator.js";
import type { ClinicalScribeProviderRuntime } from "./clinical-scribe-provider-runtime.js";
import { wavDurationMs } from "../adapters/asr/wav-audio.js";

interface ServiceDependencies {
  clinicalGateway: ClinicalGateway;
  sessionRepository: ClinicalScribeRepository;
  transcriptRepository: ClinicalScribeTranscriptRepository;
  audioStorage?: ClinicalScribeAudioStorage;
  asrProvider?: AsrBatchTranscriptionProvider;
  noteDraftGenerator?: ScribeNoteDraftGenerator;
  providerRuntime?: ClinicalScribeProviderRuntime;
  now?: () => Date;
  newId?: () => string;
}

export interface TranscriptRequestIdentity {
  context: RequestContext;
  encounterId: string;
  sessionId: string;
  actor: ClinicalScribeDoctorActor;
  correlationId: string;
}

function transcriptHash(transcript: ScribeTranscript): string {
  return createHash("sha256")
    .update(
      JSON.stringify(
        transcript.spans.map((span) => ({
          id: span.id,
          originalText: span.originalText,
          revisedText: span.revisedText,
          speaker: span.speaker,
          uncertainty: span.uncertainty,
        })),
      ),
    )
    .digest("hex");
}

function domainError(error: unknown): AppError {
  if (error instanceof ClinicalScribeTranscriptDomainError) {
    const statusCode = error.code === "TRANSCRIPT_VERSION_CONFLICT" ? 409 : 422;
    return new AppError(statusCode, error.code, error.message, false, {
      cause: error,
    });
  }
  if (error instanceof AsrBatchTranscriptionError) {
    const nestedCause =
      error.cause && typeof error.cause === "object" && "code" in error.cause
        ? error.cause
        : error;
    return new AppError(503, error.code, error.message, error.retryable, {
      cause: nestedCause,
    });
  }
  if (error instanceof ScribeNoteDraftGeneratorError) {
    return new AppError(
      503,
      error.code,
      error.detailCode === "LLM_NO_EXTRACTABLE_FACTS"
        ? "未提炼到可用病历事实。转写仍可核对，请继续手工病历或明确重试提炼。"
        : error.message,
      error.retryable,
      {
        cause: error.detailCode
          ? Object.assign(new Error(error.detailCode), {
              code: error.detailCode,
            })
          : error,
      },
    );
  }
  return error instanceof AppError
    ? error
    : new AppError(
        503,
        "CLINICAL_SCRIBE_DEPENDENCY_UNAVAILABLE",
        "转写服务依赖暂不可用。",
        true,
        { cause: error },
      );
}

export class ClinicalScribeTranscriptApplicationService {
  private readonly now: () => Date;
  private readonly newId: () => string;
  private readonly asr: AsrBatchTranscriptionProvider;
  private readonly generator: ScribeNoteDraftGenerator;

  constructor(private readonly dependencies: ServiceDependencies) {
    this.now = dependencies.now ?? (() => new Date());
    this.newId = dependencies.newId ?? randomUUID;
    this.asr = new ValidatedAsrBatchTranscriptionProvider(
      dependencies.asrProvider ??
        new RuntimeLockedAsrBatchTranscriptionProvider(),
    );
    this.generator =
      dependencies.noteDraftGenerator ??
      new RuntimeLockedScribeNoteDraftGenerator();
  }

  async transcribeStoppedSession(
    input: TranscriptRequestIdentity & {
      idempotencyKey: string;
      durationMs: number;
      contentType: string;
    },
  ): Promise<{ transcript: ScribeTranscript; replayed: boolean }> {
    const session = await this.requireStoppedSession(input);
    try {
      const existing =
        await this.dependencies.transcriptRepository.findBySession(input);
      if (existing) {
        await this.finalizeAudioAfterTranscript(input, session);
        return { transcript: existing, replayed: true };
      }
      if (session.storageState === "DELETED") {
        throw new AppError(
          409,
          "CLINICAL_SCRIBE_AUDIO_UNAVAILABLE",
          "音频已删除，无法生成转写；请继续手工记录。",
          false,
        );
      }
      const asr = this.dependencies.providerRuntime
        ? await this.dependencies.providerRuntime.resolveAsr({
            context: input.context,
            encounterId: input.encounterId,
            sessionId: input.sessionId,
            storageObjectRef: session.storageObjectRef,
            actorId: input.actor.id,
            correlationId: input.correlationId,
          })
        : this.asr;
      const durationMs = await this.resolveAudioDurationMs(input, session);
      const result = await asr.transcribeBatch({
        tenantId: input.context.tenantId,
        clinicId: input.context.clinicId,
        encounterId: input.encounterId,
        storageObjectRef: session.storageObjectRef,
        durationMs,
        contentType: input.contentType,
        correlationId: input.correlationId,
      });
      const transcript = createTranscriptFromAsrResult({
        id: this.newId(),
        sessionId: session.id,
        tenantId: session.tenantId,
        clinicId: session.clinicId,
        encounterId: session.encounterId,
        result,
        occurredAt: this.now().toISOString(),
        newSpanId: (index) => `${this.newId()}-span-${index + 1}`,
      });
      const created = await this.dependencies.transcriptRepository.create({
        ...input,
        transcript,
      });
      await this.finalizeAudioAfterTranscript(input, session);
      return created;
    } catch (error) {
      throw domainError(error);
    }
  }

  async readTranscript(
    input: TranscriptRequestIdentity,
  ): Promise<ScribeTranscript | undefined> {
    await this.requireReadableSession(input);
    return this.dependencies.transcriptRepository.findBySession(input);
  }

  async labelSpeaker(
    input: TranscriptRequestIdentity & {
      spanId: string;
      speaker: SpeakerLabel;
      expectedVersion: number;
    },
  ): Promise<ScribeTranscript> {
    await this.requireReadableSession(input);
    const transcript = await this.requireTranscript(input);
    try {
      const next = labelTranscriptSpeaker(transcript, {
        spanId: input.spanId,
        speaker: input.speaker,
        expectedVersion: input.expectedVersion,
        occurredAt: this.now().toISOString(),
      });
      return await this.dependencies.transcriptRepository.update({
        ...input,
        transcript: next,
        auditAction: "SPEAKER_LABELED",
      });
    } catch (error) {
      throw domainError(error);
    }
  }

  async reviseSpan(
    input: TranscriptRequestIdentity & {
      spanId: string;
      revisedText: string;
      expectedVersion: number;
    },
  ): Promise<ScribeTranscript> {
    await this.requireReadableSession(input);
    const transcript = await this.requireTranscript(input);
    try {
      const next = reviseTranscriptSpan(transcript, {
        spanId: input.spanId,
        revisedText: input.revisedText,
        expectedVersion: input.expectedVersion,
        occurredAt: this.now().toISOString(),
      });
      return await this.dependencies.transcriptRepository.update({
        ...input,
        transcript: next,
        auditAction: "SPAN_REVISED",
      });
    } catch (error) {
      throw domainError(error);
    }
  }

  async generateNoteDraft(
    input: TranscriptRequestIdentity & { idempotencyKey: string },
  ): Promise<{ draft: ScribeWorkingNoteDraft; replayed: boolean }> {
    await this.requireReadableSession(input);
    const transcript = await this.requireTranscript(input);
    try {
      const generator = this.dependencies.providerRuntime
        ? await this.dependencies.providerRuntime.resolveNoteDraft({
            context: input.context,
            actorId: input.actor.id,
            correlationId: input.correlationId,
          })
        : this.generator;
      const generated = await generator.generate({
        tenantId: input.context.tenantId,
        clinicId: input.context.clinicId,
        encounterId: input.encounterId,
        transcriptId: transcript.id,
        correlationId: input.correlationId,
        spans: transcript.spans.map((span) => ({
          id: span.id,
          speaker: span.speaker,
          text: span.revisedText,
          uncertainty: span.uncertainty,
        })),
      });
      const fields = validateScribeNoteDraftCandidate(transcript, generated);
      const draft: ScribeWorkingNoteDraft = {
        id: this.newId(),
        transcriptId: transcript.id,
        sessionId: input.sessionId,
        tenantId: input.context.tenantId,
        clinicId: input.context.clinicId,
        encounterId: input.encounterId,
        formalState: "DRAFT_AI_GENERATED",
        draftOnly: true,
        fields: fields.fields,
        generatorProvider: generated.provider,
        generatorModel: generated.model,
        generatorModelVersion: generated.modelVersion,
        originalTranscriptHash: transcriptHash(transcript),
        version: 1,
        createdAt: this.now().toISOString(),
      };
      return await this.dependencies.transcriptRepository.saveNoteDraft({
        ...input,
        draft,
      });
    } catch (error) {
      throw domainError(error);
    }
  }

  async readNoteDraft(
    input: TranscriptRequestIdentity,
  ): Promise<ScribeWorkingNoteDraft | undefined> {
    await this.requireReadableSession(input);
    return this.dependencies.transcriptRepository.findNoteDraft(input);
  }

  private async requireReadableSession(input: TranscriptRequestIdentity) {
    await this.dependencies.clinicalGateway.getEncounter(
      input.context,
      input.encounterId,
    );
    const session =
      await this.dependencies.sessionRepository.findScopedSession(input);
    if (!session) {
      throw new AppError(
        404,
        "CLINICAL_SCRIBE_SESSION_NOT_FOUND",
        "未找到当前录音会话。",
        false,
      );
    }
    if (session.status === "CONSENT_WITHDRAWN") {
      throw new AppError(
        409,
        "CLINICAL_SCRIBE_CONSENT_WITHDRAWN",
        "同意已撤回，转写与草稿不可再使用。",
        false,
      );
    }
    return session;
  }

  private async requireStoppedSession(input: TranscriptRequestIdentity) {
    const session = await this.requireReadableSession(input);
    if (session.status !== "STOPPED") {
      throw new AppError(
        409,
        "CLINICAL_SCRIBE_SESSION_NOT_STOPPED",
        "仅已停止的录音会话可以生成转写。",
        false,
      );
    }
    return session;
  }

  private async finalizeAudioAfterTranscript(
    input: TranscriptRequestIdentity,
    session: ClinicalScribeSession,
  ): Promise<void> {
    if (!this.dependencies.audioStorage || session.storageState === "DELETED") {
      return;
    }
    try {
      await this.dependencies.audioStorage.deleteSessionContainer({
        context: input.context,
        encounterId: input.encounterId,
        sessionId: session.id,
        storageObjectRef: session.storageObjectRef,
      });
      await this.dependencies.sessionRepository.updateStorageState({
        context: input.context,
        encounterId: input.encounterId,
        sessionId: session.id,
        actor: input.actor,
        correlationId: input.correlationId,
        state: "DELETED",
        occurredAt: this.now().toISOString(),
      });
    } catch (error) {
      try {
        await this.dependencies.sessionRepository.updateStorageState({
          context: input.context,
          encounterId: input.encounterId,
          sessionId: session.id,
          actor: input.actor,
          correlationId: input.correlationId,
          state: "DELETION_PENDING",
          failureCode: "CLINICAL_SCRIBE_POST_TRANSCRIPT_DELETE_FAILED",
          occurredAt: this.now().toISOString(),
        });
      } catch {
        // The original deletion failure remains the actionable error.
      }
      throw new AppError(
        503,
        "CLINICAL_SCRIBE_STORAGE_DELETE_FAILED",
        "转写已保存，但原始录音删除失败，已进入重试处置。请继续手工病历。",
        true,
        { cause: error },
      );
    }
  }

  private async requireTranscript(input: TranscriptRequestIdentity) {
    const transcript =
      await this.dependencies.transcriptRepository.findBySession(input);
    if (!transcript) {
      throw new AppError(
        404,
        "CLINICAL_SCRIBE_TRANSCRIPT_NOT_FOUND",
        "未找到当前转写。",
        false,
      );
    }
    return transcript;
  }

  private async resolveAudioDurationMs(
    input: TranscriptRequestIdentity & { durationMs: number },
    session: ClinicalScribeSession,
  ): Promise<number> {
    const fallback = Math.max(1, input.durationMs);
    if (!this.dependencies.audioStorage) return fallback;
    try {
      const audio = await this.dependencies.audioStorage.readSessionAudio({
        context: input.context,
        encounterId: input.encounterId,
        sessionId: session.id,
        storageObjectRef: session.storageObjectRef,
      });
      return wavDurationMs(audio.bytes) ?? fallback;
    } catch (error) {
      if (
        error instanceof AppError &&
        error.code === "CLINICAL_SCRIBE_AUDIO_UNAVAILABLE"
      ) {
        return fallback;
      }
      throw error;
    }
  }
}
