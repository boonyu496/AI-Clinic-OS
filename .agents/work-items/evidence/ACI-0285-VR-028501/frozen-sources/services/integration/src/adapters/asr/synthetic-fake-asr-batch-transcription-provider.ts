import {
  AsrBatchTranscriptionError,
  type AsrBatchTranscriptionProvider,
  type AsrBatchTranscriptionResult,
} from "../../ports/asr-batch-transcription-provider.js";

/** Contract-test adapter. It must never be used as a production ASR provider. */
export class SyntheticFakeAsrBatchTranscriptionProvider implements AsrBatchTranscriptionProvider {
  readonly classification = "SYNTHETIC_TEST_ONLY" as const;

  constructor(
    private readonly scriptedOutcome:
      AsrBatchTranscriptionResult | AsrBatchTranscriptionError,
  ) {}

  async transcribeBatch(): Promise<AsrBatchTranscriptionResult> {
    if (this.scriptedOutcome instanceof AsrBatchTranscriptionError) {
      throw this.scriptedOutcome;
    }
    return structuredClone(this.scriptedOutcome);
  }
}
