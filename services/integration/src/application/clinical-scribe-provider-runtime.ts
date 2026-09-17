import { IflytekLfasrBatchTranscriptionProvider } from "../adapters/asr/iflytek-lfasr-batch-transcription-provider.js";
import { OpenAiCompatibleNoteDraftGenerator } from "../adapters/scribe/openai-compatible-note-draft-generator.js";
import { OpenAiCompatibleDiagnosisCandidateGenerator } from "../adapters/scribe/openai-compatible-diagnosis-candidate-generator.js";
import type { ProviderEndpointPolicy } from "../adapters/provider/provider-outbound-policy.js";
import type { RequestContext } from "../domain/patient.js";
import { isProviderEndpointAllowed } from "../domain/scribe-runtime-policy.js";
import { AppError } from "../errors.js";
import type { AsrBatchTranscriptionProvider } from "../ports/asr-batch-transcription-provider.js";
import type { ClinicalScribeAudioStorage } from "../ports/clinical-scribe-audio-storage.js";
import {
  ProviderCredentialUnavailableError,
  type ProviderSecretCustody,
} from "../ports/provider-secret-custody.js";
import type { ScribeNoteDraftGenerator } from "../ports/scribe-note-draft-generator.js";
import type { DiagnosisCodeCandidateGenerator } from "../ports/diagnosis-code-candidate-generator.js";

export interface ClinicalScribeProviderRuntime {
  resolveAsr(input: {
    context: RequestContext;
    encounterId: string;
    sessionId: string;
    storageObjectRef: string;
    actorId: string;
    correlationId: string;
  }): Promise<AsrBatchTranscriptionProvider>;
  resolveNoteDraft(input: {
    context: RequestContext;
    actorId: string;
    correlationId: string;
  }): Promise<ScribeNoteDraftGenerator>;
  resolveDiagnosisCandidate?(input: {
    context: RequestContext;
    actorId: string;
    correlationId: string;
  }): Promise<DiagnosisCodeCandidateGenerator>;
}

export class CustodiedClinicalScribeProviderRuntime implements ClinicalScribeProviderRuntime {
  constructor(
    private readonly dependencies: {
      custody: ProviderSecretCustody;
      wrappingKeyHex: string;
      audioStorage: ClinicalScribeAudioStorage;
      fetchImplementation?: typeof fetch;
      endpointPolicy?: ProviderEndpointPolicy;
      timeoutMs?: number;
    },
  ) {}

  async resolveAsr(input: {
    context: RequestContext;
    encounterId: string;
    sessionId: string;
    storageObjectRef: string;
    actorId: string;
    correlationId: string;
  }): Promise<AsrBatchTranscriptionProvider> {
    try {
      const credential =
        await this.dependencies.custody.resolveAssignedCredential({
          ...input.context,
          kind: "ASR_TRANSCRIPTION",
          wrappingKeyHex: this.dependencies.wrappingKeyHex,
          actorId: input.actorId,
          correlationId: input.correlationId,
        });
      if (credential.payload.vendor !== "IFLYTEK") {
        throw new Error("ASR provider assignment is not IFLYTEK");
      }
      return new IflytekLfasrBatchTranscriptionProvider({
        credentials: credential.payload,
        ...(this.dependencies.endpointPolicy
          ? { endpointPolicy: this.dependencies.endpointPolicy }
          : {}),
        ...(this.dependencies.fetchImplementation
          ? { fetchImplementation: this.dependencies.fetchImplementation }
          : {}),
        loadAudio: async (storageObjectRef) => {
          const audio = await this.dependencies.audioStorage.readSessionAudio({
            context: input.context,
            encounterId: input.encounterId,
            sessionId: input.sessionId,
            storageObjectRef,
          });
          return { bytes: audio.bytes, fileName: audio.fileName };
        },
      });
    } catch (error) {
      throw this.unavailable(error, "ASR_RUNTIME_UNAVAILABLE");
    }
  }

  async resolveNoteDraft(input: {
    context: RequestContext;
    actorId: string;
    correlationId: string;
  }): Promise<ScribeNoteDraftGenerator> {
    try {
      const credential =
        await this.dependencies.custody.resolveAssignedCredential({
          ...input.context,
          kind: "LLM_NOTE_DRAFT",
          wrappingKeyHex: this.dependencies.wrappingKeyHex,
          actorId: input.actorId,
          correlationId: input.correlationId,
        });
      if (credential.payload.vendor === "IFLYTEK") {
        throw new Error("LLM provider assignment is not an LLM credential");
      }
      if (
        !isProviderEndpointAllowed(
          credential.payload.endpoint,
          this.dependencies.endpointPolicy,
        )
      ) {
        throw new Error("LLM provider endpoint is forbidden");
      }
      return new OpenAiCompatibleNoteDraftGenerator({
        vendor: credential.payload.vendor,
        apiKey: credential.payload.apiKey,
        endpoint: credential.payload.endpoint,
        ...(this.dependencies.endpointPolicy
          ? { endpointPolicy: this.dependencies.endpointPolicy }
          : {}),
        ...(this.dependencies.fetchImplementation
          ? { fetchImplementation: this.dependencies.fetchImplementation }
          : {}),
        ...(this.dependencies.timeoutMs
          ? { timeoutMs: this.dependencies.timeoutMs }
          : {}),
        ...(credential.payload.model
          ? { model: credential.payload.model }
          : {}),
      });
    } catch (error) {
      throw this.unavailable(error, "NOTE_DRAFT_RUNTIME_UNAVAILABLE");
    }
  }

  async resolveDiagnosisCandidate(input: {
    context: RequestContext;
    actorId: string;
    correlationId: string;
  }): Promise<DiagnosisCodeCandidateGenerator> {
    try {
      const credential =
        await this.dependencies.custody.resolveAssignedCredential({
          ...input.context,
          kind: "LLM_NOTE_DRAFT",
          wrappingKeyHex: this.dependencies.wrappingKeyHex,
          actorId: input.actorId,
          correlationId: input.correlationId,
        });
      if (credential.payload.vendor === "IFLYTEK") {
        throw new Error("LLM provider assignment is not an LLM credential");
      }
      if (
        !isProviderEndpointAllowed(
          credential.payload.endpoint,
          this.dependencies.endpointPolicy,
        )
      ) {
        throw new Error("LLM provider endpoint is forbidden");
      }
      return new OpenAiCompatibleDiagnosisCandidateGenerator({
        vendor: credential.payload.vendor,
        apiKey: credential.payload.apiKey,
        endpoint: credential.payload.endpoint,
        ...(this.dependencies.endpointPolicy
          ? { endpointPolicy: this.dependencies.endpointPolicy }
          : {}),
        ...(this.dependencies.fetchImplementation
          ? { fetchImplementation: this.dependencies.fetchImplementation }
          : {}),
        ...(this.dependencies.timeoutMs
          ? { timeoutMs: this.dependencies.timeoutMs }
          : {}),
        ...(credential.payload.model
          ? { model: credential.payload.model }
          : {}),
      });
    } catch (error) {
      throw this.unavailable(error, "DIAGNOSIS_CANDIDATE_UNAVAILABLE");
    }
  }

  private unavailable(error: unknown, code: string): AppError {
    const message =
      error instanceof ProviderCredentialUnavailableError
        ? "当前诊所未分配可用的供应商能力。"
        : "供应商运行时不可用，已保留手工病历流程。";
    return new AppError(503, code, message, false);
  }
}
