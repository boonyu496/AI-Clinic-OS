export type AsrBatchTranscriptionErrorCode =
  "ASR_UNAVAILABLE" | "ASR_TIMEOUT" | "ASR_INVALID_RESPONSE" | "ASR_REJECTED";

export type AsrSegmentUncertainty =
  "NONE" | "LOW_CONFIDENCE" | "UNRECOGNIZED" | "AMBIGUOUS";

export interface AsrBatchTranscriptionInput {
  tenantId: string;
  clinicId: string;
  encounterId: string;
  storageObjectRef: string;
  durationMs: number;
  contentType: string;
  languageHint?: string;
  correlationId: string;
}

export interface AsrBatchTranscriptionSegment {
  startMs: number;
  endMs: number;
  text: string;
  confidence: number;
  uncertainty: AsrSegmentUncertainty;
}

export interface AsrBatchTranscriptionResult {
  provider: string;
  model: string;
  modelVersion: string;
  language: string;
  segments: AsrBatchTranscriptionSegment[];
}

export interface AsrBatchTranscriptionProvider {
  transcribeBatch(
    input: AsrBatchTranscriptionInput,
  ): Promise<AsrBatchTranscriptionResult>;
}

export class AsrBatchTranscriptionError extends Error {
  readonly manualWorkflowRequired = true;

  constructor(
    readonly code: AsrBatchTranscriptionErrorCode,
    readonly retryable: boolean,
    options?: ErrorOptions,
  ) {
    super("语音转写不可用，请继续手工记录。", options);
    this.name = "AsrBatchTranscriptionError";
  }
}
