import { z } from "zod";

import {
  AsrBatchTranscriptionError,
  type AsrBatchTranscriptionInput,
  type AsrBatchTranscriptionProvider,
  type AsrBatchTranscriptionResult,
} from "../../ports/asr-batch-transcription-provider.js";

const scopedId = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/);

const inputSchema = z.object({
  tenantId: scopedId,
  clinicId: scopedId,
  encounterId: scopedId,
  storageObjectRef: z
    .string()
    .trim()
    .regex(/^scribe\/[A-Za-z0-9._/-]{1,512}$/)
    .refine((value) => value.split("/").every((part) => part && part !== "..")),
  durationMs: z.number().int().positive(),
  contentType: z
    .string()
    .trim()
    .regex(/^audio\/[A-Za-z0-9.+-]{1,64}$/),
  languageHint: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/)
    .optional(),
  correlationId: z.uuid(),
});

const segmentSchema = z.object({
  startMs: z.number().int().nonnegative(),
  endMs: z.number().int().positive(),
  text: z.string().trim().min(1).max(10_000),
  confidence: z.number().min(0).max(1),
  uncertainty: z.enum(["NONE", "LOW_CONFIDENCE", "UNRECOGNIZED", "AMBIGUOUS"]),
});

const resultSchema = z.object({
  provider: z.string().trim().min(1).max(128),
  model: z.string().trim().min(1).max(128),
  modelVersion: z.string().trim().min(1).max(128),
  language: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/),
  segments: z.array(segmentSchema).min(1).max(10_000),
});

function invalidRequest(): AsrBatchTranscriptionError {
  return new AsrBatchTranscriptionError("ASR_REJECTED", false);
}

function invalidResponse(): AsrBatchTranscriptionError {
  return new AsrBatchTranscriptionError("ASR_INVALID_RESPONSE", false);
}

function validateResult(
  value: unknown,
  durationMs: number,
): AsrBatchTranscriptionResult {
  const parsed = resultSchema.safeParse(value);
  if (!parsed.success) throw invalidResponse();

  let previousEndMs = 0;
  for (const segment of parsed.data.segments) {
    if (
      segment.endMs <= segment.startMs ||
      segment.endMs > durationMs ||
      segment.startMs < previousEndMs
    ) {
      throw invalidResponse();
    }
    previousEndMs = segment.endMs;
  }
  return parsed.data;
}

export class ValidatedAsrBatchTranscriptionProvider implements AsrBatchTranscriptionProvider {
  constructor(private readonly delegate: AsrBatchTranscriptionProvider) {}

  async transcribeBatch(
    input: AsrBatchTranscriptionInput,
  ): Promise<AsrBatchTranscriptionResult> {
    const parsedInput = inputSchema.safeParse(input);
    if (!parsedInput.success) throw invalidRequest();
    const validatedInput: AsrBatchTranscriptionInput = {
      tenantId: parsedInput.data.tenantId,
      clinicId: parsedInput.data.clinicId,
      encounterId: parsedInput.data.encounterId,
      storageObjectRef: parsedInput.data.storageObjectRef,
      durationMs: parsedInput.data.durationMs,
      contentType: parsedInput.data.contentType,
      correlationId: parsedInput.data.correlationId,
      ...(parsedInput.data.languageHint
        ? { languageHint: parsedInput.data.languageHint }
        : {}),
    };

    try {
      const result = await this.delegate.transcribeBatch(validatedInput);
      return validateResult(result, parsedInput.data.durationMs);
    } catch (error) {
      if (error instanceof AsrBatchTranscriptionError) throw error;
      throw new AsrBatchTranscriptionError("ASR_UNAVAILABLE", true);
    }
  }
}
