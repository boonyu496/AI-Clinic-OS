import { createHash } from "node:crypto";
import type { AiDraft, AiDraftGenerateInput } from "../domain/ai-draft.js";
import { AppError } from "../errors.js";
import type {
  AiDraftRepository,
  AtomicApplyReviewedAiDraftPort,
  AtomicApplyReviewedAiDraftResult,
} from "../ports/ai-draft-repository.js";
import type { NoteDraftInput } from "../domain/clinical-note.js";
import { AiProviderFailure, type AiProvider } from "../ports/ai-provider.js";
import type { RequestContext } from "../domain/patient.js";
import { ProviderCredentialUnavailableError } from "../ports/provider-secret-custody.js";
import type { ResolvedStructuredAiProvider } from "./custodied-structured-ai-provider.js";

export interface GenerateAiDraftCommand {
  context: RequestContext;
  encounterId: string;
  patientId: string;
  doctorId: string;
  idempotencyKey: string;
  correlationId: string;
  input: AiDraftGenerateInput;
}

export interface AiDraftApplicationServiceOptions {
  provider?: AiProvider;
  resolveProvider?: (input: {
    context: RequestContext;
    actorId: string;
    correlationId: string;
  }) => Promise<ResolvedStructuredAiProvider>;
  repository: AiDraftRepository;
  atomicApplyPort?: AtomicApplyReviewedAiDraftPort;
  model?: string;
}

export interface ApplyReviewedAiDraftCommand {
  context: RequestContext;
  encounterId: string;
  patientId: string;
  doctorId: string;
  aiDraftId: string;
  expectedDraftVersion: number;
  idempotencyKey: string;
  correlationId: string;
  note: NoteDraftInput;
}

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function failureStatus(
  code: AiProviderFailure["code"],
): "FAILED" | "TIMEOUT" | "RATE_LIMITED" | "INVALID_OUTPUT" {
  switch (code) {
    case "TIMEOUT":
      return "TIMEOUT";
    case "RATE_LIMITED":
      return "RATE_LIMITED";
    case "INVALID_OUTPUT":
      return "INVALID_OUTPUT";
    default:
      return "FAILED";
  }
}

function toApplicationError(error: AiProviderFailure): AppError {
  switch (error.code) {
    case "TIMEOUT":
      return new AppError(
        504,
        "AI_PROVIDER_TIMEOUT",
        "AI 助手请求超时，请继续使用手工病历草稿。",
        true,
      );
    case "RATE_LIMITED":
      return new AppError(
        429,
        "AI_PROVIDER_RATE_LIMITED",
        "AI 助手当前限流，请稍后重试。",
        true,
      );
    case "INVALID_OUTPUT":
      return new AppError(
        422,
        "AI_OUTPUT_BLOCKED",
        "AI 输出未通过安全结构校验，未保存为候选。",
        false,
      );
    default:
      return new AppError(
        503,
        "AI_PROVIDER_UNAVAILABLE",
        "AI 助手暂时不可用，请继续使用手工病历草稿。",
        error.retryable,
      );
  }
}

/**
 * Application layer for the one allowed WP-MVP-04A generation flow. This class
 * deliberately has no EncounterNoteRepository/FHIR/ERP dependency, which makes
 * an AI provider unable to mutate clinical records by construction.
 */
export class AiDraftApplicationService {
  constructor(private readonly options: AiDraftApplicationServiceOptions) {}

  private async resolveRuntime(command: GenerateAiDraftCommand): Promise<{
    provider: AiProvider;
    model: string;
  }> {
    if (this.options.resolveProvider) {
      try {
        return await this.options.resolveProvider({
          context: command.context,
          actorId: command.doctorId,
          correlationId: command.correlationId,
        });
      } catch (error) {
        if (error instanceof ProviderCredentialUnavailableError) {
          throw new AppError(
            503,
            "AI_PROVIDER_UNCONFIGURED",
            "AI 助手未配置，仍可继续使用手工病历草稿。",
            false,
          );
        }
        throw error;
      }
    }
    if (!this.options.provider || !this.options.model) {
      throw new AppError(
        503,
        "AI_PROVIDER_UNCONFIGURED",
        "AI 助手未配置，仍可继续使用手工病历草稿。",
        false,
      );
    }
    return { provider: this.options.provider, model: this.options.model };
  }

  async applyReviewedAiDraftToNoteDraft(
    command: ApplyReviewedAiDraftCommand,
  ): Promise<AtomicApplyReviewedAiDraftResult> {
    const atomicApplyPort = this.options.atomicApplyPort;
    if (!atomicApplyPort) {
      throw new AppError(
        503,
        "AI_ATOMIC_APPLY_UNCONFIGURED",
        "AI 候选原子应用未配置，系统不会写入病历草稿。",
        false,
      );
    }
    return atomicApplyPort.applyReviewedAiDraftToNoteDraft({
      context: command.context,
      encounterId: command.encounterId,
      patientId: command.patientId,
      aiDraftId: command.aiDraftId,
      actorId: command.doctorId,
      expectedDraftVersion: command.expectedDraftVersion,
      idempotencyKey: command.idempotencyKey,
      correlationId: command.correlationId,
      note: command.note,
    });
  }

  async generate(command: GenerateAiDraftCommand): Promise<AiDraft> {
    const runtime = await this.resolveRuntime(command);
    const requestHash = hash(
      JSON.stringify({
        purpose: "synthetic-ai-note-draft-v1",
        narrative: command.input.syntheticNarrative,
      }),
    );
    const run = await this.options.repository.createRun({
      context: command.context,
      encounterId: command.encounterId,
      patientId: command.patientId,
      doctorId: command.doctorId,
      model: runtime.model,
      promptVersion: "ai-note-structuring-v1",
      requestHash,
      idempotencyKey: command.idempotencyKey,
      correlationId: command.correlationId,
    });

    if (run.status === "SUCCEEDED") {
      const replay = await this.options.repository.findDraftByRun({
        context: command.context,
        encounterId: command.encounterId,
        patientId: command.patientId,
        runId: run.id,
        actorId: command.doctorId,
        correlationId: command.correlationId,
      });
      if (replay) return replay;
    }
    if (run.status !== "PENDING") {
      throw new AppError(
        409,
        "AI_REQUEST_ALREADY_PROCESSED",
        "相同 AI 请求已完成或失败，请使用新的幂等键重试。",
        false,
      );
    }

    try {
      const generated = await runtime.provider.generateStructuredDraft({
        runId: run.id,
        syntheticNarrative: command.input.syntheticNarrative,
        model: runtime.model,
        promptVersion: "ai-note-structuring-v1",
        correlationId: command.correlationId,
      });
      return await this.options.repository.completeRunAndCreateDraft({
        context: command.context,
        runId: run.id,
        patientId: command.patientId,
        encounterId: command.encounterId,
        candidate: generated.candidate,
        responseHash: hash(generated.responseHashMaterial),
        latencyMs: generated.latencyMs,
        correlationId: command.correlationId,
      });
    } catch (error) {
      const providerFailure =
        error instanceof AiProviderFailure
          ? error
          : new AiProviderFailure("PROVIDER_UNAVAILABLE", true);
      await this.options.repository.failRun({
        context: command.context,
        runId: run.id,
        patientId: command.patientId,
        encounterId: command.encounterId,
        status: failureStatus(providerFailure.code),
        errorCode: providerFailure.code,
        correlationId: command.correlationId,
      });
      throw toApplicationError(providerFailure);
    }
  }
}
