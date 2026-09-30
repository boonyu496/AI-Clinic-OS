/** Explicit synthetic audio probe through the real LFASR adapter; never prints audio or credentials. */
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { IflytekLfasrBatchTranscriptionProvider } from "../../../services/integration/src/adapters/asr/iflytek-lfasr-batch-transcription-provider.js";
import {
  concatenatePcm16MonoWav,
  wavDurationMs,
} from "../../../services/integration/src/adapters/asr/wav-audio.js";
import { AsrBatchTranscriptionError } from "../../../services/integration/src/ports/asr-batch-transcription-provider.js";

async function main(): Promise<void> {
  const audioPath = process.env.IFLYTEK_TEST_AUDIO_PATH!;
  const bytes = await readFile(audioPath);
  try {
    concatenatePcm16MonoWav([bytes]);
  } catch {
    throw new Error("LIVE_AUDIO_INVALID");
  }
  const durationMs = wavDurationMs(bytes);
  if (!durationMs || durationMs < 1_000 || durationMs > 300_000) {
    throw new Error("LIVE_AUDIO_INVALID");
  }
  const provider = new IflytekLfasrBatchTranscriptionProvider({
    credentials: {
      vendor: "IFLYTEK",
      appId: process.env.IFLYTEK_APPID!,
      apiKey: process.env.IFLYTEK_APIKEY!,
      apiSecret: "",
    },
    loadAudio: async () => ({ bytes, fileName: "synthetic.wav" }),
  });
  const result = await provider.transcribeBatch({
    tenantId: "synthetic-probe",
    clinicId: "synthetic-probe",
    encounterId: "synthetic-probe",
    storageObjectRef: "synthetic-probe",
    durationMs,
    contentType: "audio/wav",
    languageHint: "zh-CN",
    correlationId: "00000000-0000-4000-8000-000000000001",
  });
  if (result.segments.length === 0) throw new Error("LIVE_TRANSCRIPT_EMPTY");
  console.log(
    JSON.stringify({
      status: "LIVE_PROVIDER_SUCCESS",
      audioSha256: createHash("sha256").update(bytes).digest("hex"),
      durationMs,
      segmentCount: result.segments.length,
      firstStartMs: result.segments[0]?.startMs,
      lastEndMs: result.segments.at(-1)?.endMs,
      speakerAttribution: "UNVERIFIED",
    }),
  );
}

main().catch((error: unknown) => {
  const code =
    error instanceof AsrBatchTranscriptionError
      ? error.code
      : "LIVE_PROBE_FAILED";
  const upstreamCode =
    error instanceof AsrBatchTranscriptionError &&
    error.cause &&
    typeof error.cause === "object" &&
    "code" in error.cause &&
    typeof error.cause.code === "string" &&
    /^\d{5,6}$/u.test(error.cause.code)
      ? error.cause.code
      : undefined;
  console.error(
    JSON.stringify({ status: "LIVE_PROVIDER_FAILED", code, upstreamCode }),
  );
  process.exitCode = 1;
});
