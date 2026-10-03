import { createHash, randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { encodePcm16MonoWav } from "../adapters/asr/wav-audio.js";
import { SyntheticFakeAsrBatchTranscriptionProvider } from "../adapters/asr/synthetic-fake-asr-batch-transcription-provider.js";
import { InMemoryClinicalScribeCaptureRepository } from "../adapters/construction/in-memory-clinical-scribe-capture-repository.js";
import { InMemoryClinicalScribeRepository } from "../adapters/construction/in-memory-clinical-scribe-repository.js";
import { InMemoryClinicalScribeTranscriptRepository } from "../adapters/construction/in-memory-clinical-scribe-transcript-repository.js";
import { InMemoryEncryptedClinicalScribeStorage } from "../adapters/construction/in-memory-encrypted-clinical-scribe-storage.js";
import { FixedClinicalScribeConsentMaterialProvider } from "../adapters/construction/fixed-clinical-scribe-consent-material.js";
import { buildApp } from "../app.js";
import { consentMaterialContentHash } from "../domain/clinical-scribe.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";

const consentText =
  "合成测试：已告知本次问诊录音用途并可随时暂停、停止或撤回。";
const material = {
  version: "capture-consent-v1",
  displayText: consentText,
  contentSha256: consentMaterialContentHash(consentText),
  approvedAt: "2026-09-16T00:00:00.000Z",
  status: "APPROVED" as const,
  syntheticTestOnly: true,
};
const headers = {
  "x-tenant-id": "tenant-a",
  "x-clinic-id": "clinic-a",
  "idempotency-key": "capture-test",
};

function principal(): AuthenticatedPrincipal {
  return {
    id: "doctor-1",
    roleAssignments: [
      {
        role: "DOCTOR",
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        active: true,
      },
    ],
    clinicMemberships: [
      { tenantId: "tenant-a", clinicId: "clinic-a", active: true },
    ],
    clinicalQualifications: [
      {
        type: "PHYSICIAN",
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        active: true,
      },
    ],
  };
}

function gateway(): ClinicalGateway {
  return {
    getEncounter: vi.fn().mockResolvedValue({
      id: "encounter-1",
      patientId: "patient-1",
      status: "in-progress",
      startedAt: "2026-09-16T00:00:00.000Z",
    }),
  } as unknown as ClinicalGateway;
}

function testApp(capture = new InMemoryClinicalScribeCaptureRepository()) {
  const sessions = new InMemoryClinicalScribeRepository();
  const storage = new InMemoryEncryptedClinicalScribeStorage();
  const transcripts = new InMemoryClinicalScribeTranscriptRepository();
  return {
    capture,
    app: buildApp({
      clinicalGateway: gateway(),
      principalResolver: { resolve: vi.fn().mockResolvedValue(principal()) },
      clinicalScribeRepository: sessions,
      clinicalScribeCaptureRepository: capture,
      clinicalScribeConsentMaterialProvider:
        new FixedClinicalScribeConsentMaterialProvider(material),
      clinicalScribeAudioStorage: storage,
      clinicalScribeTranscriptRepository: transcripts,
      asrBatchTranscriptionProvider:
        new SyntheticFakeAsrBatchTranscriptionProvider({
          provider: "SYNTHETIC_TEST_ONLY",
          model: "capture-fixture",
          modelVersion: "1",
          language: "zh-CN",
          segments: [
            {
              startMs: 0,
              endMs: 1_000,
              text: "合成主诉内容。",
              confidence: 0.98,
              uncertainty: "NONE",
            },
          ],
        }),
      scribeNoteDraftGenerator: {
        classification: "SYNTHETIC_TEST_ONLY",
        generate: vi.fn().mockImplementation(async (input) => ({
          formalState: "DRAFT_AI_GENERATED",
          draftOnly: true,
          provider: "SYNTHETIC_TEST_ONLY",
          model: "capture-draft-fixture",
          modelVersion: "1",
          fields: [
            {
              field: "CHIEF_COMPLAINT",
              text: "合成主诉内容。",
              sourceSpanIds: [input.spans[0].id],
              uncertaintyPreserved: false,
            },
          ],
        })),
      },
    }),
  };
}

describe("ACI-0226 remote clinical scribe capture", () => {
  it("releases only a stopped, stale, zero-chunk capture after the doctor explicitly requests it", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-26T12:00:00.000Z"));
    const { app, capture } = testApp();
    try {
      const deviceId = randomUUID();
      expect(
        (
          await app.inject({
            method: "POST",
            url: "/v1/clinical-scribe/capture-devices/arm",
            headers,
            payload: { deviceId },
          })
        ).statusCode,
      ).toBe(200);
      const started = await app.inject({
        method: "POST",
        url: "/v1/encounters/encounter-1/clinical-scribe/sessions",
        headers: { ...headers, "idempotency-key": "stale-empty-start" },
        payload: {
          captureDeviceId: deviceId,
          consent: {
            materialVersion: material.version,
            materialContentSha256: material.contentSha256,
            subject: "PATIENT",
            method: "VERBAL",
            confirmedAt: new Date().toISOString(),
            explicitlyConfirmed: true,
          },
        },
      });
      expect(started.statusCode).toBe(200);
      const session = started.json().data.session;
      expect(
        (
          await app.inject({
            method: "POST",
            url: `/v1/clinical-scribe/capture-devices/${deviceId}/heartbeat`,
            headers,
            payload: {
              acknowledgement: {
                commandVersion: 1,
                state: "RECORDING",
                activeRecordingMs: 1_000,
              },
            },
          })
        ).statusCode,
      ).toBe(200);
      const stopped = await app.inject({
        method: "POST",
        url: `/v1/encounters/encounter-1/clinical-scribe/sessions/${session.id}/actions`,
        headers: { ...headers, "idempotency-key": "stale-empty-stop" },
        payload: { action: "STOP", expectedVersion: session.version },
      });
      expect(stopped.statusCode).toBe(200);
      const acknowledged = await app.inject({
        method: "POST",
        url: `/v1/clinical-scribe/capture-devices/${deviceId}/heartbeat`,
        headers,
        payload: {
          acknowledgement: {
            commandVersion: 2,
            state: "UPLOADING",
            activeRecordingMs: 1_000,
          },
        },
      });
      expect(acknowledged.json().data.run.state).toBe("UPLOADING");
      const active = await app.inject({
        method: "GET",
        url: "/v1/clinical-scribe/capture-runs/current",
        headers,
      });
      expect(active.json().data.capture).toMatchObject({
        sessionId: session.id,
        state: "UPLOADING",
      });
      expect(JSON.stringify(active.json())).not.toContain("patient-1");
      const tooEarly = await app.inject({
        method: "POST",
        url: "/v1/clinical-scribe/capture-runs/stale-empty/release",
        headers,
        payload: { sessionId: session.id },
      });
      expect(tooEarly.statusCode).toBe(409);
      vi.setSystemTime(new Date("2026-09-26T12:01:01.000Z"));
      const wav = encodePcm16MonoWav(new Float32Array(16_000), 16_000);
      const uploaded = await app.inject({
        method: "PUT",
        url: `/v1/encounters/encounter-1/clinical-scribe/sessions/${session.id}/audio-chunks/0`,
        headers,
        payload: {
          deviceId,
          durationMs: 1_000,
          contentSha256: createHash("sha256").update(wav).digest("hex"),
          base64: Buffer.from(wav).toString("base64"),
        },
      });
      expect(uploaded.statusCode).toBe(200);
      const hasAudio = await app.inject({
        method: "POST",
        url: "/v1/clinical-scribe/capture-runs/stale-empty/release",
        headers,
        payload: { sessionId: session.id },
      });
      expect(hasAudio.statusCode).toBe(409);
      expect(hasAudio.json().error.code).toBe("CAPTURE_RECOVERY_HAS_AUDIO");
      await capture.deleteChunks({
        context: { tenantId: "tenant-a", clinicId: "clinic-a" },
        actor: { id: "doctor-1", role: "DOCTOR" },
        correlationId: "test-cleanup",
        encounterId: "encounter-1",
        sessionId: session.id,
        deviceId,
        occurredAt: new Date().toISOString(),
      });
      const released = await app.inject({
        method: "POST",
        url: "/v1/clinical-scribe/capture-runs/stale-empty/release",
        headers,
        payload: { sessionId: session.id },
      });
      expect(released.statusCode).toBe(200);
      expect(released.json().data.capture).toMatchObject({
        state: "FAILED",
        failureCode: "CAPTURE_AUDIO_INCOMPLETE",
      });
      expect(capture.auditEvents).toContain("CAPTURE_FAILED");
      const cleared = await app.inject({
        method: "GET",
        url: "/v1/clinical-scribe/capture-runs/current",
        headers,
      });
      expect(cleared.json().data.capture).toBeNull();
    } finally {
      await app.close();
      vi.useRealTimers();
    }
  });

  it("arms, records, uploads contiguous WAV, finalizes once, and exposes only a draft", async () => {
    const { app } = testApp();
    const deviceId = randomUUID();
    const armed = await app.inject({
      method: "POST",
      url: "/v1/clinical-scribe/capture-devices/arm",
      headers,
      payload: { deviceId },
    });
    expect(armed.statusCode).toBe(200);
    expect(armed.json().data.device.state).toBe("READY");

    const started = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-1/clinical-scribe/sessions",
      headers,
      payload: {
        captureDeviceId: deviceId,
        consent: {
          materialVersion: material.version,
          materialContentSha256: material.contentSha256,
          subject: "PATIENT",
          method: "VERBAL",
          confirmedAt: new Date().toISOString(),
          explicitlyConfirmed: true,
        },
      },
    });
    expect(started.statusCode).toBe(200);
    const session = started.json().data.session;
    expect(started.json().data.capture.state).toBe("STARTING");
    expect(JSON.stringify(started.json())).not.toContain("patient-1");

    const startedAck = await app.inject({
      method: "POST",
      url: `/v1/clinical-scribe/capture-devices/${deviceId}/heartbeat`,
      headers,
      payload: {
        acknowledgement: {
          commandVersion: 1,
          state: "RECORDING",
          activeRecordingMs: 1_000,
        },
      },
    });
    expect(startedAck.json().data.run.state).toBe("RECORDING");

    const hidden = await app.inject({
      method: "POST",
      url: `/v1/clinical-scribe/capture-devices/${deviceId}/heartbeat`,
      headers,
      payload: {
        acknowledgement: {
          commandVersion: 1,
          state: "INTERRUPTED",
          activeRecordingMs: 1_000,
        },
      },
    });
    expect(hidden.json().data.run.state).toBe("INTERRUPTED");
    const resumed = await app.inject({
      method: "POST",
      url: `/v1/encounters/encounter-1/clinical-scribe/sessions/${session.id}/actions`,
      headers: { ...headers, "idempotency-key": "capture-resume" },
      payload: { action: "RESUME", expectedVersion: session.version },
    });
    expect(resumed.statusCode).toBe(200);
    expect(resumed.json().data.session).toMatchObject({
      status: "RECORDING",
      version: 1,
    });
    const resumeAck = await app.inject({
      method: "POST",
      url: `/v1/clinical-scribe/capture-devices/${deviceId}/heartbeat`,
      headers,
      payload: {
        acknowledgement: {
          commandVersion: 2,
          state: "RECORDING",
          activeRecordingMs: 1_000,
        },
      },
    });
    expect(resumeAck.json().data.run.state).toBe("RECORDING");

    const wav = encodePcm16MonoWav(new Float32Array(16_000), 16_000);
    const uploaded = await app.inject({
      method: "PUT",
      url: `/v1/encounters/encounter-1/clinical-scribe/sessions/${session.id}/audio-chunks/0`,
      headers,
      payload: {
        deviceId,
        durationMs: 1_000,
        contentSha256: createHash("sha256").update(wav).digest("hex"),
        base64: Buffer.from(wav).toString("base64"),
      },
    });
    expect(uploaded.statusCode).toBe(200);

    const stopped = await app.inject({
      method: "POST",
      url: `/v1/encounters/encounter-1/clinical-scribe/sessions/${session.id}/actions`,
      headers: { ...headers, "idempotency-key": "capture-stop" },
      payload: { action: "STOP", expectedVersion: session.version },
    });
    expect(stopped.statusCode).toBe(200);
    const stopAck = await app.inject({
      method: "POST",
      url: `/v1/clinical-scribe/capture-devices/${deviceId}/heartbeat`,
      headers,
      payload: {
        acknowledgement: {
          commandVersion: 3,
          state: "UPLOADING",
          activeRecordingMs: 1_000,
        },
      },
    });
    expect(stopAck.json().data.run.state).toBe("UPLOADING");

    const finalized = await app.inject({
      method: "POST",
      url: `/v1/encounters/encounter-1/clinical-scribe/sessions/${session.id}/audio/finalize`,
      headers,
      payload: { deviceId },
    });
    expect(finalized.statusCode).toBe(200);
    expect(finalized.json().data.capture.state).toBe("DRAFT_READY");
    const replay = await app.inject({
      method: "POST",
      url: `/v1/encounters/encounter-1/clinical-scribe/sessions/${session.id}/audio/finalize`,
      headers,
      payload: { deviceId },
    });
    expect(replay.json().data.replayed).toBe(true);

    const draft = await app.inject({
      method: "GET",
      url: `/v1/encounters/encounter-1/clinical-scribe/sessions/${session.id}/note-draft`,
      headers,
    });
    expect(draft.json().data.noteDraft).toMatchObject({
      formalState: "DRAFT_AI_GENERATED",
      draftOnly: true,
    });
    expect(JSON.stringify(draft.json())).not.toContain("CLINICIAN_CONFIRMED");
    await app.close();
  });

  it("rolls back arming when required audit is unavailable", async () => {
    const capture = new InMemoryClinicalScribeCaptureRepository();
    capture.failAudit = true;
    const { app } = testApp(capture);
    const response = await app.inject({
      method: "POST",
      url: "/v1/clinical-scribe/capture-devices/arm",
      headers,
      payload: { deviceId: randomUUID() },
    });
    expect(response.statusCode).toBe(503);
    await app.close();
  });
});
