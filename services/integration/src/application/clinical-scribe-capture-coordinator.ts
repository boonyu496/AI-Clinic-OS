import { concatenatePcm16MonoWav } from "../adapters/asr/wav-audio.js";
import {
  captureConnectionIsUnstable,
  validateCompleteCapture,
  type CaptureCommandAction,
  type CaptureFailureCode,
  type CaptureRunState,
} from "../domain/clinical-scribe-capture.js";
import { AppError } from "../errors.js";
import type { ClinicalScribeAudioStorage } from "../ports/clinical-scribe-audio-storage.js";
import type {
  ClinicalScribeCaptureRepository,
  ReadCaptureRunInput,
} from "../ports/clinical-scribe-capture-repository.js";
import type { ClinicalScribeDoctorActor } from "../ports/clinical-scribe-repository.js";
import type { ClinicalScribeRepository } from "../ports/clinical-scribe-repository.js";
import type { RequestContext } from "../domain/patient.js";
import type { ClinicalScribeTranscriptApplicationService } from "./clinical-scribe-transcript-application-service.js";

interface Identity {
  context: RequestContext;
  actor: ClinicalScribeDoctorActor;
  correlationId: string;
}

interface Dependencies {
  repository: ClinicalScribeCaptureRepository;
  sessionRepository?: ClinicalScribeRepository;
  audioStorage?: ClinicalScribeAudioStorage;
  transcriptService?: ClinicalScribeTranscriptApplicationService;
  now?: () => Date;
}

function captureError(error: unknown): AppError {
  const code = error instanceof Error ? error.message : "";
  if (code === "CAPTURE_LIMIT_REACHED") {
    return new AppError(413, code, "录音已达到 30 分钟或 64MiB 上限。", false);
  }
  if (code === "CAPTURE_AUDIO_INCOMPLETE") {
    return new AppError(
      422,
      code,
      "录音分片不完整，未生成提要；请继续手工记录。",
      false,
    );
  }
  return error instanceof AppError
    ? error
    : new AppError(
        503,
        "CAPTURE_PROCESSING_FAILED",
        "录音处理失败；请继续手工记录。",
        true,
        { cause: error },
      );
}

export class ClinicalScribeCaptureCoordinator {
  private readonly now: () => Date;

  constructor(private readonly dependencies: Dependencies) {
    this.now = dependencies.now ?? (() => new Date());
  }

  armDevice(input: Identity & { deviceId: string }) {
    return this.dependencies.repository.armDevice({
      ...input,
      occurredAt: this.now().toISOString(),
    });
  }

  readDevice(input: Identity & { deviceId?: string }) {
    return this.dependencies.repository.readDevice({
      ...input,
      occurredAt: this.now().toISOString(),
    });
  }

  readActiveRun(input: Identity) {
    return this.dependencies.repository.readActiveRun({
      ...input,
      occurredAt: this.now().toISOString(),
    });
  }

  releaseStaleEmptyRun(input: Identity & { sessionId: string }) {
    return this.dependencies.repository.releaseStaleEmptyRun({
      ...input,
      occurredAt: this.now().toISOString(),
    });
  }

  setActiveEncounter(
    input: Identity & {
      deviceId: string;
      expectedBindingVersion: number;
      encounterId?: string;
      patientLabel?: string;
    },
  ) {
    return this.dependencies.repository.setActiveEncounter({
      ...input,
      occurredAt: this.now().toISOString(),
    });
  }

  bindRun(
    input: Identity & {
      encounterId: string;
      sessionId: string;
      deviceId: string;
    },
  ) {
    return this.dependencies.repository.bindRun({
      ...input,
      occurredAt: this.now().toISOString(),
    });
  }

  async readRun(input: Omit<ReadCaptureRunInput, "occurredAt">) {
    const now = this.now();
    const scoped = { ...input, occurredAt: now.toISOString() };
    const run = await this.dependencies.repository.readRun(scoped);
    if (!run) return undefined;
    if (
      ["STARTING", "RECORDING", "PAUSED"].includes(run.state) &&
      run.commandVersion > run.acknowledgedCommandVersion &&
      now.getTime() - Date.parse(run.commandIssuedAt) >= 10_000
    ) {
      return this.dependencies.repository.updateRunState({
        ...scoped,
        state: "INTERRUPTED",
        failureCode: "CAPTURE_COMMAND_TIMEOUT",
        auditEvent: "CAPTURE_INTERRUPTED",
      });
    }
    if (
      ["STARTING", "RECORDING", "PAUSED"].includes(run.state) &&
      captureConnectionIsUnstable(run.lastHeartbeatAt, now) &&
      now.getTime() - Date.parse(run.lastHeartbeatAt) >= 10_000
    ) {
      return this.dependencies.repository.updateRunState({
        ...scoped,
        state: "INTERRUPTED",
        failureCode: "CAPTURE_DEVICE_OFFLINE",
        auditEvent: "CAPTURE_INTERRUPTED",
      });
    }
    return run;
  }

  async queueCommand(
    input: Identity & {
      encounterId: string;
      sessionId: string;
      action: CaptureCommandAction;
      idempotencyKey: string;
    },
  ) {
    const occurredAt = this.now().toISOString();
    const result = await this.dependencies.repository.queueCommand({
      ...input,
      occurredAt,
    });
    if (input.action === "WITHDRAW_CONSENT") {
      await this.dependencies.repository.deleteChunks({
        ...input,
        occurredAt,
        deviceId: result.run.deviceId,
      });
    }
    return result;
  }

  heartbeat(
    input: Identity & {
      deviceId: string;
      microphoneReady?: boolean;
      acknowledgement?: {
        sessionId?: string | undefined;
        encounterId?: string | undefined;
        commandVersion: number;
        state: CaptureRunState;
        activeRecordingMs: number;
      };
    },
  ) {
    return this.dependencies.repository.heartbeat({
      ...input,
      occurredAt: this.now().toISOString(),
    });
  }

  writeChunk(
    input: Identity & {
      encounterId: string;
      sessionId: string;
      deviceId: string;
      sequence: number;
      durationMs: number;
      contentSha256: string;
      bytes: Uint8Array;
    },
  ) {
    return this.dependencies.repository.writeChunk({
      ...input,
      occurredAt: this.now().toISOString(),
      manifest: {
        sequence: input.sequence,
        durationMs: input.durationMs,
        contentSha256: input.contentSha256,
        byteLength: input.bytes.byteLength,
      },
    });
  }

  async finalize(
    input: Identity & {
      encounterId: string;
      sessionId: string;
      deviceId: string;
    },
  ) {
    const identity = { ...input, occurredAt: this.now().toISOString() };
    const existing = await this.dependencies.repository.readRun(identity);
    if (existing?.failureCode === "CAPTURE_ENCOUNTER_CHANGED") {
      throw new AppError(
        409,
        "CAPTURE_ENCOUNTER_CHANGED",
        "就诊已切换，旧采音会话不能继续。",
        false,
      );
    }
    let processingState: CaptureRunState = "UPLOADING";
    let processingStarted = false;
    try {
      const run = await this.dependencies.repository.readRun(identity);
      if (!run || run.deviceId !== input.deviceId) {
        throw new AppError(
          404,
          "CAPTURE_RUN_NOT_FOUND",
          "未找到采音会话。",
          false,
        );
      }
      if (run.state === "DRAFT_READY") return { run, replayed: true };
      const retryDraft =
        run.state === "FAILED" &&
        [
          "CAPTURE_DRAFT_EMPTY",
          "CAPTURE_DRAFT_INVALID",
          "CAPTURE_DRAFT_UNAVAILABLE",
        ].includes(run.failureCode ?? "");
      if (
        !retryDraft &&
        !["UPLOADING", "TRANSCRIBING", "DRAFTING"].includes(run.state)
      ) {
        throw new AppError(
          409,
          "CAPTURE_NOT_READY_TO_FINALIZE",
          "采音设备尚未确认停止或尾片尚未上传。",
          false,
        );
      }
      // A finished recording must not reclaim the active recording slot when
      // explicitly retrying extraction from its retained transcript.
      processingState = retryDraft ? "DRAFTING" : run.state;
      processingStarted = true;
      const sessionRepository = this.dependencies.sessionRepository;
      const audioStorage = this.dependencies.audioStorage;
      const transcriptService = this.dependencies.transcriptService;
      if (!sessionRepository || !audioStorage || !transcriptService) {
        throw new AppError(
          503,
          "CLINICAL_SCRIBE_PROCESSING_UNCONFIGURED",
          "录音处理链路尚未配置。",
          false,
        );
      }
      const session = await sessionRepository.findScopedSession({
        context: input.context,
        encounterId: input.encounterId,
        sessionId: input.sessionId,
        actor: input.actor,
        correlationId: input.correlationId,
      });
      if (!session) {
        throw new AppError(
          404,
          "CLINICAL_SCRIBE_SESSION_NOT_FOUND",
          "未找到当前录音会话。",
          false,
        );
      }
      let durationMs = Math.max(1, run.activeRecordingMs);
      if (processingState === "UPLOADING") {
        const chunks = await this.dependencies.repository.readChunks({
          ...identity,
          deviceId: input.deviceId,
        });
        const totals = validateCompleteCapture(
          chunks.map((chunk) => chunk.manifest),
        );
        durationMs = totals.durationMs;
        const wav = concatenatePcm16MonoWav(chunks.map((chunk) => chunk.bytes));
        await audioStorage.writeSessionAudio({
          context: input.context,
          encounterId: input.encounterId,
          sessionId: input.sessionId,
          storageObjectRef: session.storageObjectRef,
          actor: input.actor,
          correlationId: input.correlationId,
          idempotencyKey: `capture-finalize:${input.sessionId}`,
          bytes: wav,
          contentType: "audio/wav",
          fileName: `${input.sessionId}.wav`,
        });
        await this.setState(identity, "TRANSCRIBING", "AUDIO_SEALED");
        processingState = "TRANSCRIBING";
        await this.dependencies.repository.deleteChunks({
          ...identity,
          deviceId: input.deviceId,
        });
      }
      if (processingState === "TRANSCRIBING") {
        await transcriptService.transcribeStoppedSession({
          context: input.context,
          encounterId: input.encounterId,
          sessionId: input.sessionId,
          actor: input.actor,
          correlationId: input.correlationId,
          idempotencyKey: `capture-transcribe:${input.sessionId}`,
          durationMs,
          contentType: "audio/wav",
        });
        await this.setState(identity, "DRAFTING", "DRAFTING_STARTED");
        processingState = "DRAFTING";
      }
      await transcriptService.generateNoteDraft({
        context: input.context,
        encounterId: input.encounterId,
        sessionId: input.sessionId,
        actor: input.actor,
        correlationId: input.correlationId,
        idempotencyKey: `capture-draft:${input.sessionId}`,
      });
      const ready = await this.setState(identity, "DRAFT_READY", "DRAFT_READY");
      return { run: ready, replayed: false };
    } catch (error) {
      const mapped = captureError(error);
      if (!processingStarted) throw mapped;
      const completed = await this.dependencies.repository.readRun(identity);
      if (completed?.state === "DRAFT_READY")
        return { run: completed, replayed: true };
      const fatalFailure =
        mapped.code === "CAPTURE_AUDIO_INCOMPLETE" ||
        mapped.code === "CAPTURE_LIMIT_REACHED";
      const failureCode: CaptureFailureCode | undefined = fatalFailure
        ? (mapped.code as CaptureFailureCode)
        : processingState === "DRAFTING"
          ? mapped.code === "SCRIBE_NOTE_DRAFT_EMPTY" ||
            (mapped.cause instanceof Error &&
              mapped.cause.message === "LLM_NO_EXTRACTABLE_FACTS")
            ? "CAPTURE_DRAFT_EMPTY"
            : mapped.code === "NOTE_DRAFT_GENERATOR_INVALID_OUTPUT" ||
                mapped.code.startsWith("SCRIBE_NOTE_DRAFT_")
              ? "CAPTURE_DRAFT_INVALID"
              : "CAPTURE_DRAFT_UNAVAILABLE"
          : undefined;
      try {
        const failed = await this.dependencies.repository.updateRunState({
          ...identity,
          state: fatalFailure || failureCode ? "FAILED" : processingState,
          ...(failureCode ? { failureCode } : {}),
          auditEvent: "CAPTURE_FAILED",
        });
        if (failed.state === "DRAFT_READY")
          return { run: failed, replayed: true };
      } catch {
        // Preserve the original processing failure; audit-backed state update is best effort here.
      }
      throw mapped;
    }
  }

  private setState(
    input: ReadCaptureRunInput,
    state: CaptureRunState,
    auditEvent:
      | "AUDIO_SEALED"
      | "TRANSCRIPTION_STARTED"
      | "DRAFTING_STARTED"
      | "DRAFT_READY",
  ) {
    return this.dependencies.repository.updateRunState({
      ...input,
      state,
      auditEvent,
    });
  }
}
