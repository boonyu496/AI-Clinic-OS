import {
  AsrBatchTranscriptionError,
  type AsrBatchTranscriptionProvider,
  type AsrBatchTranscriptionResult,
} from "../../ports/asr-batch-transcription-provider.js";

/** Default adapter until D-03 approves and configures a real provider. */
export class RuntimeLockedAsrBatchTranscriptionProvider implements AsrBatchTranscriptionProvider {
  async transcribeBatch(): Promise<AsrBatchTranscriptionResult> {
    throw new AsrBatchTranscriptionError("ASR_UNAVAILABLE", false);
  }
}
