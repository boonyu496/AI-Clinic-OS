import { describe, expect, it, vi } from "vitest";
import { SyntheticFakeAsrBatchTranscriptionProvider } from "../adapters/asr/synthetic-fake-asr-batch-transcription-provider.js";
import { FixedClinicalScribeConsentMaterialProvider } from "../adapters/construction/fixed-clinical-scribe-consent-material.js";
import { InMemoryClinicalScribeRepository } from "../adapters/construction/in-memory-clinical-scribe-repository.js";
import { InMemoryClinicalScribeTranscriptRepository } from "../adapters/construction/in-memory-clinical-scribe-transcript-repository.js";
import { InMemoryEncryptedClinicalScribeStorage } from "../adapters/construction/in-memory-encrypted-clinical-scribe-storage.js";
import { RuntimeLockedScribeNoteDraftGenerator } from "../adapters/scribe/runtime-locked-scribe-note-draft-generator.js";
import { SyntheticFakeScribeNoteDraftGenerator } from "../adapters/scribe/synthetic-fake-scribe-note-draft-generator.js";
import { consentMaterialContentHash } from "../domain/clinical-scribe.js";
import {
  AsrBatchTranscriptionError,
  type AsrBatchTranscriptionResult,
} from "../ports/asr-batch-transcription-provider.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import { ClinicalScribeApplicationService } from "./clinical-scribe-application-service.js";
import { ClinicalScribeTranscriptApplicationService } from "./clinical-scribe-transcript-application-service.js";

const now = new Date("2026-09-07T02:00:00.000Z");
const displayText =
  "SYNTHETIC_TEST_ONLY：同意本次问诊录音，并可随时暂停、停止或撤回。";
const material = {
  version: "synthetic-v1",
  displayText,
  contentSha256: consentMaterialContentHash(displayText),
  approvedAt: "2026-09-01T00:00:00.000Z",
  expiresAt: "2026-10-01T00:00:00.000Z",
  status: "APPROVED" as const,
  syntheticTestOnly: true,
};
const identity = {
  context: { tenantId: "tenant-a", clinicId: "clinic-a" },
  encounterId: "enc-1",
  actor: { id: "doctor-1", role: "DOCTOR" as const },
  correlationId: "11111111-1111-4111-8111-111111111111",
};
const consent = {
  materialVersion: material.version,
  materialContentSha256: material.contentSha256,
  subject: "PATIENT" as const,
  method: "VERBAL" as const,
  confirmedAt: "2026-09-07T01:55:00.000Z",
  explicitlyConfirmed: true as const,
};
const asrResult: AsrBatchTranscriptionResult = {
  provider: "SYNTHETIC_TEST_ONLY",
  model: "synthetic-contract-fixture",
  modelVersion: "1",
  language: "zh-CN",
  segments: [
    {
      startMs: 0,
      endMs: 1_500,
      text: "患者陈述合成测试内容。",
      confidence: 0.96,
      uncertainty: "NONE",
    },
    {
      startMs: 1_500,
      endMs: 4_000,
      text: "药名听辨不确定，需人工核对。",
      confidence: 0.42,
      uncertainty: "LOW_CONFIDENCE",
    },
  ],
};

function gateway(): ClinicalGateway {
  return {
    async checkReady() {},
    async getEncounter() {
      return {
        id: "enc-1",
        patientId: "patient-1",
        status: "in-progress",
        startedAt: "2026-09-07T01:00:00.000Z",
      };
    },
    async searchPatientCandidates() {
      return [];
    },
    async getPatientCandidate() {
      throw new Error("not used");
    },
    async registerPatient() {
      throw new Error("not used");
    },
    async startEncounter() {
      throw new Error("not used");
    },
    async getDoctorWorkspace() {
      throw new Error("not used");
    },
  };
}

async function stoppedSession() {
  const sessionRepository = new InMemoryClinicalScribeRepository();
  const storage = new InMemoryEncryptedClinicalScribeStorage();
  const sessions = new ClinicalScribeApplicationService({
    clinicalGateway: gateway(),
    repository: sessionRepository,
    consentMaterialProvider: new FixedClinicalScribeConsentMaterialProvider(
      material,
    ),
    audioStorage: storage,
    now: () => now,
    newId: () => "session-1",
  });
  await sessions.startSession({
    ...identity,
    idempotencyKey: "start-key-0001",
    consent,
  });
  await sessions.transitionSession({
    ...identity,
    sessionId: "session-1",
    action: "STOP",
    expectedVersion: 1,
    idempotencyKey: "stop-key-0001",
  });
  return { sessionRepository, storage };
}

function transcriptService(options?: {
  asr?: ConstructorParameters<
    typeof ClinicalScribeTranscriptApplicationService
  >[0]["asrProvider"];
  generator?: ConstructorParameters<
    typeof ClinicalScribeTranscriptApplicationService
  >[0]["noteDraftGenerator"];
  sessionRepository: InMemoryClinicalScribeRepository;
  transcripts?: InMemoryClinicalScribeTranscriptRepository;
  audioStorage?: InMemoryEncryptedClinicalScribeStorage;
}) {
  const transcripts =
    options?.transcripts ?? new InMemoryClinicalScribeTranscriptRepository();
  const service = new ClinicalScribeTranscriptApplicationService({
    clinicalGateway: gateway(),
    sessionRepository: options.sessionRepository,
    transcriptRepository: transcripts,
    ...(options?.asr ? { asrProvider: options.asr } : {}),
    ...(options?.generator ? { noteDraftGenerator: options.generator } : {}),
    ...(options?.audioStorage ? { audioStorage: options.audioStorage } : {}),
    now: () => now,
    newId: () => "generated-1",
  });
  return { service, transcripts };
}

describe("ClinicalScribeTranscriptApplicationService", () => {
  it("keeps MANUAL_WORKFLOW when runtime ASR is locked", async () => {
    const { sessionRepository } = await stoppedSession();
    const { service, transcripts } = transcriptService({ sessionRepository });

    await expect(
      service.transcribeStoppedSession({
        ...identity,
        sessionId: "session-1",
        idempotencyKey: "transcribe-1",
        durationMs: 4_000,
        contentType: "audio/wav",
      }),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: "ASR_UNAVAILABLE",
    });
    await expect(
      service.readTranscript({ ...identity, sessionId: "session-1" }),
    ).resolves.toBeUndefined();
    expect(transcripts.auditEvents).toEqual([]);
  });

  it("keeps nested iFlytek cause codes on ASR failures for operator logs", async () => {
    const { sessionRepository, storage } = await stoppedSession();
    const { service } = transcriptService({
      sessionRepository,
      audioStorage: storage,
      asr: {
        async transcribeBatch() {
          throw new AsrBatchTranscriptionError("ASR_REJECTED", false, {
            cause: Object.assign(new Error("iflytek-rejected"), {
              code: "26610",
            }),
          });
        },
      },
    });
    await expect(
      service.transcribeStoppedSession({
        ...identity,
        sessionId: "session-1",
        idempotencyKey: "transcribe-nested-cause",
        durationMs: 4_000,
        contentType: "audio/wav",
      }),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: "ASR_REJECTED",
      message: "语音转写不可用，请继续手工记录。",
      cause: { code: "26610" },
    });
    expect(storage.containerCount()).toBe(1);
  });

  it("ingests synthetic ASR with UNKNOWN speakers and preserves uncertainty", async () => {
    const { sessionRepository, storage } = await stoppedSession();
    expect(storage.containerCount()).toBe(1);
    const { service } = transcriptService({
      sessionRepository,
      asr: new SyntheticFakeAsrBatchTranscriptionProvider(asrResult),
      audioStorage: storage,
    });

    const ingested = await service.transcribeStoppedSession({
      ...identity,
      sessionId: "session-1",
      idempotencyKey: "transcribe-1",
      durationMs: 4_000,
      contentType: "audio/wav",
    });

    expect(ingested.replayed).toBe(false);
    expect(ingested.transcript.spans.map((span) => span.speaker)).toEqual([
      "UNKNOWN",
      "UNKNOWN",
    ]);
    expect(ingested.transcript.spans[1]).toMatchObject({
      uncertainty: "LOW_CONFIDENCE",
      asrConfidence: 0.42,
    });
    expect(storage.containerCount()).toBe(0);
  });

  it("does not delete audio when runtime ASR is locked", async () => {
    const { sessionRepository, storage } = await stoppedSession();
    const { service } = transcriptService({
      sessionRepository,
      audioStorage: storage,
    });
    await expect(
      service.transcribeStoppedSession({
        ...identity,
        sessionId: "session-1",
        idempotencyKey: "transcribe-locked",
        durationMs: 4_000,
        contentType: "audio/wav",
      }),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: "ASR_UNAVAILABLE",
    });
    expect(storage.containerCount()).toBe(1);
  });

  it("fails closed to manual handling when delete-after-transcript fails", async () => {
    const { sessionRepository, storage } = await stoppedSession();
    storage.failDelete = true;
    const transcribeBatch = vi.fn().mockResolvedValue(asrResult);
    const { service } = transcriptService({
      sessionRepository,
      asr: { transcribeBatch },
      audioStorage: storage,
    });
    await expect(
      service.transcribeStoppedSession({
        ...identity,
        sessionId: "session-1",
        idempotencyKey: "transcribe-delete-fail",
        durationMs: 4_000,
        contentType: "audio/wav",
      }),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: "CLINICAL_SCRIBE_STORAGE_DELETE_FAILED",
    });
    expect(storage.containerCount()).toBe(1);
    expect(transcribeBatch).toHaveBeenCalledTimes(1);
    await expect(
      sessionRepository.readCurrentSession(identity),
    ).resolves.toMatchObject({ storageState: "DELETION_PENDING" });

    storage.failDelete = false;
    await expect(
      service.transcribeStoppedSession({
        ...identity,
        sessionId: "session-1",
        idempotencyKey: "transcribe-delete-fail",
        durationMs: 4_000,
        contentType: "audio/wav",
      }),
    ).resolves.toMatchObject({ replayed: true });
    expect(transcribeBatch).toHaveBeenCalledTimes(1);
    expect(storage.containerCount()).toBe(0);
    await expect(
      sessionRepository.readCurrentSession(identity),
    ).resolves.toMatchObject({ storageState: "DELETED" });
  });

  it("labels, revises, and generates a DRAFT_AI_GENERATED working-layer note", async () => {
    const { sessionRepository } = await stoppedSession();
    const { service, transcripts } = transcriptService({
      sessionRepository,
      asr: new SyntheticFakeAsrBatchTranscriptionProvider(asrResult),
      generator: new SyntheticFakeScribeNoteDraftGenerator(),
    });
    const ingested = await service.transcribeStoppedSession({
      ...identity,
      sessionId: "session-1",
      idempotencyKey: "transcribe-1",
      durationMs: 4_000,
      contentType: "audio/wav",
    });
    const labeled = await service.labelSpeaker({
      ...identity,
      sessionId: "session-1",
      spanId: ingested.transcript.spans[0]!.id,
      speaker: "PATIENT",
      expectedVersion: 1,
    });
    const revised = await service.reviseSpan({
      ...identity,
      sessionId: "session-1",
      spanId: ingested.transcript.spans[1]!.id,
      revisedText: "药名待人工核对。",
      expectedVersion: 2,
    });
    expect(revised.spans[1]).toMatchObject({
      originalText: "药名听辨不确定，需人工核对。",
      revisedText: "药名待人工核对。",
      uncertainty: "LOW_CONFIDENCE",
    });
    const generated = await service.generateNoteDraft({
      ...identity,
      sessionId: "session-1",
      idempotencyKey: "draft-1",
    });
    expect(generated.draft).toMatchObject({
      formalState: "DRAFT_AI_GENERATED",
      draftOnly: true,
      fields: [
        {
          field: "CHIEF_COMPLAINT",
          sourceSpanIds: [labeled.spans[0]!.id],
        },
      ],
    });
    expect(transcripts.auditEvents.map((event) => event.action)).toContain(
      "NOTE_DRAFT_GENERATED",
    );
  });

  it("keeps speaker labels and note drafts on the transcribed session after audio deletion and a newer recording", async () => {
    const { sessionRepository, storage } = await stoppedSession();
    const { service } = transcriptService({
      sessionRepository,
      audioStorage: storage,
      asr: new SyntheticFakeAsrBatchTranscriptionProvider(asrResult),
      generator: new SyntheticFakeScribeNoteDraftGenerator(),
    });
    const ingested = await service.transcribeStoppedSession({
      ...identity,
      sessionId: "session-1",
      idempotencyKey: "transcribe-1",
      durationMs: 4_000,
      contentType: "audio/wav",
    });
    await expect(
      sessionRepository.readCurrentSession(identity),
    ).resolves.toMatchObject({ id: "session-1", storageState: "DELETED" });

    const later = new ClinicalScribeApplicationService({
      clinicalGateway: gateway(),
      repository: sessionRepository,
      consentMaterialProvider: new FixedClinicalScribeConsentMaterialProvider(
        material,
      ),
      audioStorage: storage,
      now: () => new Date("2026-09-07T02:10:00.000Z"),
      newId: () => "session-2",
    });
    await later.startSession({
      ...identity,
      idempotencyKey: "start-key-0002",
      consent,
    });
    await later.transitionSession({
      ...identity,
      sessionId: "session-2",
      action: "STOP",
      expectedVersion: 1,
      idempotencyKey: "stop-key-0002",
    });
    await expect(
      sessionRepository.readCurrentSession(identity),
    ).resolves.toMatchObject({ id: "session-2", status: "STOPPED" });

    const labeled = await service.labelSpeaker({
      ...identity,
      sessionId: "session-1",
      spanId: ingested.transcript.spans[0]!.id,
      speaker: "PATIENT",
      expectedVersion: 1,
    });
    expect(labeled.spans[0]?.speaker).toBe("PATIENT");
    const generated = await service.generateNoteDraft({
      ...identity,
      sessionId: "session-1",
      idempotencyKey: "draft-after-repeat",
    });
    expect(generated.draft).toMatchObject({
      sessionId: "session-1",
      formalState: "DRAFT_AI_GENERATED",
      draftOnly: true,
    });
  });

  it("does not invent a draft when the generator is runtime-locked", async () => {
    const { sessionRepository } = await stoppedSession();
    const { service } = transcriptService({
      sessionRepository,
      asr: new SyntheticFakeAsrBatchTranscriptionProvider(asrResult),
      generator: new RuntimeLockedScribeNoteDraftGenerator(),
    });
    await service.transcribeStoppedSession({
      ...identity,
      sessionId: "session-1",
      idempotencyKey: "transcribe-1",
      durationMs: 4_000,
      contentType: "audio/wav",
    });
    await expect(
      service.generateNoteDraft({
        ...identity,
        sessionId: "session-1",
        idempotencyKey: "draft-1",
      }),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: "NOTE_DRAFT_GENERATOR_UNAVAILABLE",
    });
  });
});
