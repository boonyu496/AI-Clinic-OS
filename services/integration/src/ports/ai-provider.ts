import type { AiDraftCandidate } from "../domain/ai-draft.js";

export type AiProviderFailureCode =
  | "PROVIDER_UNAVAILABLE"
  | "RATE_LIMITED"
  | "TIMEOUT"
  | "INVALID_OUTPUT";

export class AiProviderFailure extends Error {
  constructor(
    readonly code: AiProviderFailureCode,
    readonly retryable: boolean,
    message = "AI Provider 调用失败。",
  ) {
    super(message);
    this.name = "AiProviderFailure";
  }
}

export interface GenerateStructuredAiDraftInput {
  runId: string;
  syntheticNarrative: string;
  model: string;
  promptVersion: "ai-note-structuring-v1";
  correlationId: string;
}

export interface GeneratedStructuredAiDraft {
  candidate: AiDraftCandidate;
  responseHashMaterial: string;
  latencyMs: number;
}

/**
 * 领域/应用层只通过此端口生成结构化、事实性候选。
 * Provider 实现不得具有 Note Draft、FHIR、处方或正式病历写权限。
 */
export interface AiProvider {
  generateStructuredDraft(
    input: GenerateStructuredAiDraftInput,
  ): Promise<GeneratedStructuredAiDraft>;
}
