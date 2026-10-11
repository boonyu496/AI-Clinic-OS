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
import type { ScribeNoteDraftGenerator } from "../ports/scribe-note-draft-generator.js";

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

function testApp(
  capture = new InMemoryClinicalScribeCaptureRepository(),
  clinicalGateway = gateway(),
  authenticatedPrincipal = principal(),
  noteDraftGenerator?: ScribeNoteDraftGenerator,
) {
  const sessions = new InMemoryClinicalScribeRepository();
  const storage = new InMemoryEncryptedClinicalScribeStorage();
  const transcripts = new InMemoryClinicalScribeTranscriptRepository();
  return {
    capture,
    transcripts,
    app: buildApp({
      clinicalGateway,
      principalResolver: {
        resolve: vi.fn().mockResolvedValue(authenticatedPrincipal),
      },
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
      scribeNoteDraftGenerator: noteDraftGenerator ?? {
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
  it("ACI-0362: second segment empty extraction retains transcript, stays DRAFTING and retries without ASR", async ({
    onTestFinished,
  }) => {
    let generationCount = 0;
    const generator: ScribeNoteDraftGenerator = {
      classification: "SYNTHETIC_TEST_ONLY",
      generate: vi.fn(async (input) => ({
        formalState: "DRAFT_AI_GENERATED",
        draftOnly: true,
        provider: "SYNTHETIC_TEST_ONLY",
        model: "empty-recovery-fixture",
        modelVersion: "1",
        fields:
          ++generationCount === 2
            ? []
            : [
                {
                  field: "CHIEF_COMPLAINT",
                  text: "合成待核对事实",
                  sourceSpanIds: [input.spans[0]!.id],
                  uncertaintyPreserved: false,
                },
              ],
      })),
    };
    const asr = vi.spyOn(
      SyntheticFakeAsrBatchTranscriptionProvider.prototype,
      "transcribeBatch",
    );
    const { app } = testApp(undefined, undefined, undefined, generator);
    onTestFinished(async () => {
      asr.mockRestore();
      await app.close();
    });
    const deviceId = randomUUID();
    await app.inject({
      method: "POST",
      url: "/v1/clinical-scribe/capture-devices/arm",
      headers,
      payload: { deviceId },
    });
    await app.inject({
      method: "POST",
      url: `/v1/clinical-scribe/capture-devices/${deviceId}/heartbeat`,
      headers,
      payload: { microphoneReady: true },
    });
    const record = async (segment: number) => {
      const started = await app.inject({
        method: "POST",
        url: "/v1/encounters/encounter-1/clinical-scribe/sessions",
        headers: { ...headers, "idempotency-key": `segment-${segment}` },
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
      const heartbeat = (state: string, commandVersion: number) =>
        app.inject({
          method: "POST",
          url: `/v1/clinical-scribe/capture-devices/${deviceId}/heartbeat`,
          headers,
          payload: {
            microphoneReady: true,
            acknowledgement: { commandVersion, state, activeRecordingMs: 1000 },
          },
        });
      expect((await heartbeat("RECORDING", 1)).statusCode).toBe(200);
      const wav = encodePcm16MonoWav(new Float32Array(16000), 16000);
      expect(
        (
          await app.inject({
            method: "PUT",
            url: `/v1/encounters/encounter-1/clinical-scribe/sessions/${session.id}/audio-chunks/0`,
            headers,
            payload: {
              deviceId,
              durationMs: 1000,
              contentSha256: createHash("sha256").update(wav).digest("hex"),
              base64: Buffer.from(wav).toString("base64"),
            },
          })
        ).statusCode,
      ).toBe(200);
      expect(
        (
          await app.inject({
            method: "POST",
            url: `/v1/encounters/encounter-1/clinical-scribe/sessions/${session.id}/actions`,
            headers: {
              ...headers,
              "idempotency-key": `stop-segment-${segment}`,
            },
            payload: { action: "STOP", expectedVersion: session.version },
          })
        ).statusCode,
      ).toBe(200);
      expect((await heartbeat("UPLOADING", 2)).statusCode).toBe(200);
      const url = `/v1/encounters/encounter-1/clinical-scribe/sessions/${session.id}`;
      const finalize = () =>
        app.inject({
          method: "POST",
          url: `${url}/audio/finalize`,
          headers,
          payload: { deviceId },
        });
      return { url, finalize };
    };
    const first = await record(1);
    expect((await first.finalize()).json().data.capture.state).toBe(
      "DRAFT_READY",
    );
    const second = await record(2);
    const failed = await second.finalize();
    expect(failed.statusCode).toBe(422);
    expect(failed.json().error.code).toBe("SCRIBE_NOTE_DRAFT_EMPTY");
    const state = await app.inject({
      method: "GET",
      url: `${second.url}/capture`,
      headers,
    });
    expect(state.json().data.capture.state).toBe("DRAFTING");
    expect(state.json().data.capture.failureCode).toBe("CAPTURE_DRAFT_EMPTY");
    const transcript = await app.inject({
      method: "GET",
      url: `${second.url}/transcript`,
      headers,
    });
    expect(transcript.json().data.transcript.spans).toHaveLength(1);
    const noDraft = await app.inject({
      method: "GET",
      url: `${second.url}/note-draft`,
      headers,
    });
    expect(noDraft.json().data.noteDraft).toBeNull();
    const recovered = (await second.finalize()).json().data.capture;
    expect(recovered.state).toBe("DRAFT_READY");
    expect(recovered.failureCode).toBeUndefined();
    expect(asr).toHaveBeenCalledTimes(2);
    expect(generator.generate).toHaveBeenCalledTimes(3);
    const replay = await second.finalize();
    expect(replay.json().data.replayed).toBe(true);
    expect(generator.generate).toHaveBeenCalledTimes(3);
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
    await app.inject({
      method: "POST",
      url: `/v1/clinical-scribe/capture-devices/${deviceId}/heartbeat`,
      headers,
      payload: { microphoneReady: true },
    });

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
    const resumeRequest = (version: number, key: string) =>
      app.inject({
        method: "POST",
        url: `/v1/encounters/encounter-1/clinical-scribe/sessions/${session.id}/actions`,
        headers: { ...headers, "idempotency-key": key },
        payload: { action: "RESUME", expectedVersion: version },
      });
    expect(
      (await resumeRequest(session.version, "resume-mic-disabled")).json().error
        .code,
    ).toBe("CAPTURE_MICROPHONE_NOT_READY");
    await app.inject({
      method: "POST",
      url: `/v1/clinical-scribe/capture-devices/${deviceId}/heartbeat`,
      headers,
      payload: { microphoneReady: true },
    });
    expect(
      (await resumeRequest(session.version + 1, "resume-stale-version")).json()
        .error.code,
    ).toBe("CLINICAL_SCRIBE_VERSION_CONFLICT");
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

  it("synchronizes active encounter and patient label to device and heartbeat", async () => {
    const capture = new InMemoryClinicalScribeCaptureRepository();
    const { app } = testApp(capture);
    const deviceId = randomUUID();

    await app.inject({
      method: "POST",
      url: "/v1/clinical-scribe/capture-devices/arm",
      headers,
      payload: { deviceId },
    });

    const setRes = await app.inject({
      method: "POST",
      url: "/v1/clinical-scribe/capture-devices/active-encounter",
      headers,
      payload: {
        deviceId,
        expectedBindingVersion: 0,
        encounterId: "encounter-1",
        patientLabel: "张*",
      },
    });
    expect(setRes.statusCode).toBe(200);
    expect(setRes.json().data.device).toMatchObject({
      activeEncounterId: "encounter-1",
      activePatientLabel: "张*",
    });

    const hb = await app.inject({
      method: "POST",
      url: `/v1/clinical-scribe/capture-devices/${deviceId}/heartbeat`,
      headers,
      payload: {},
    });
    expect(hb.statusCode).toBe(200);
    expect(hb.json().data.device).toMatchObject({
      activeEncounterId: "encounter-1",
      activePatientLabel: "张*",
    });

    await app.close();
  });
});

describe("ACI0311 binding boundary", () => {
  async function request(
    label: string,
    encounterId = "encounter-1",
    capture = new InMemoryClinicalScribeCaptureRepository(),
    clinicalGateway = gateway(),
  ) {
    const { app } = testApp(capture, clinicalGateway);
    const deviceId = randomUUID();
    await app.inject({
      method: "POST",
      url: "/v1/clinical-scribe/capture-devices/arm",
      headers,
      payload: { deviceId },
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/clinical-scribe/capture-devices/active-encounter",
      headers,
      payload: {
        deviceId,
        expectedBindingVersion: 0,
        encounterId,
        patientLabel: label,
      },
    });
    await app.close();
    return response;
  }
  it.each(["张强", "张强*", "张* · 张强", "张* · 身份1234", "J* Smith"])(
    "rejects unmasked or injected label %s",
    async (label) => {
      expect((await request(label)).statusCode).toBe(400);
    },
  );
  it("rejects unresolved encounter before repository write", async () => {
    expect((await request("张*", "other-clinic")).statusCode).toBe(404);
  });
  it("requires ongoing encounter", async () => {
    const g = gateway();
    vi.mocked(g.getEncounter).mockResolvedValue({
      ...(await g.getEncounter(
        { tenantId: "tenant-a", clinicId: "clinic-a" },
        "encounter-1",
      )),
      status: "finished",
    } as never);
    expect((await request("张*", "encounter-1", undefined, g)).statusCode).toBe(
      409,
    );
  });
  it("rolls back binding on audit failure", async () => {
    const capture = new InMemoryClinicalScribeCaptureRepository();
    const { app } = testApp(capture);
    const deviceId = randomUUID();
    await app.inject({
      method: "POST",
      url: "/v1/clinical-scribe/capture-devices/arm",
      headers,
      payload: { deviceId },
    });
    capture.failAudit = true;
    const response = await app.inject({
      method: "POST",
      url: "/v1/clinical-scribe/capture-devices/active-encounter",
      headers,
      payload: {
        deviceId,
        expectedBindingVersion: 0,
        encounterId: "encounter-1",
        patientLabel: "张*",
      },
    });
    expect(response.statusCode).toBe(503);
    capture.failAudit = false;
    expect(
      (
        await capture.readDevice({
          context: { tenantId: "tenant-a", clinicId: "clinic-a" },
          actor: { id: "doctor-1", role: "DOCTOR" },
          correlationId: "test",
          occurredAt: new Date().toISOString(),
        })
      )?.activeEncounterId,
    ).toBeUndefined();
    await app.close();
  });
});

it.each(["NURSE", "NO_QUALIFICATION", "OTHER_CLINIC"])(
  "ACI0311 rejects unauthorized binding %s",
  async (kind) => {
    const user = principal();
    if (kind === "NURSE") user.roleAssignments[0]!.role = "NURSE";
    if (kind === "NO_QUALIFICATION") user.clinicalQualifications = [];
    if (kind === "OTHER_CLINIC") user.clinicMemberships = [];
    const { app, capture } = testApp(undefined, undefined, user);
    const response = await app.inject({
      method: "POST",
      url: "/v1/clinical-scribe/capture-devices/active-encounter",
      headers,
      payload: {
        deviceId: randomUUID(),
        expectedBindingVersion: 0,
        encounterId: "encounter-1",
        patientLabel: "张*",
      },
    });
    expect(response.statusCode).toBe(403);
    expect(capture.auditEvents).toHaveLength(0);
    await app.close();
  },
);

it("ACI0311 supports withdrawing old consent after switching and starting a new patient", async () => {
  const g = gateway();
  vi.mocked(g.getEncounter).mockImplementation(
    async (_context, encounterId) => ({
      id: encounterId,
      patientId: encounterId + "-patient",
      status: "in-progress",
      startedAt: new Date().toISOString(),
    }),
  );
  const { app } = testApp(undefined, g);
  const deviceId = randomUUID();
  await app.inject({
    method: "POST",
    url: "/v1/clinical-scribe/capture-devices/arm",
    headers,
    payload: { deviceId },
  });
  const bind = async (encounterId: string, expectedBindingVersion: number) =>
    app.inject({
      method: "POST",
      url: "/v1/clinical-scribe/capture-devices/active-encounter",
      headers,
      payload: {
        deviceId,
        expectedBindingVersion,
        encounterId,
        patientLabel: "张*",
      },
    });
  const start = async (encounterId: string) =>
    app.inject({
      method: "POST",
      url: `/v1/encounters/${encounterId}/clinical-scribe/sessions`,
      headers: { ...headers, "idempotency-key": encounterId },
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
  await app.inject({
    method: "POST",
    url: `/v1/clinical-scribe/capture-devices/${deviceId}/heartbeat`,
    headers,
    payload: { microphoneReady: true },
  });
  expect((await bind("encounter-a", 0)).statusCode).toBe(200);
  const old = await start("encounter-a");
  expect(old.statusCode).toBe(200);
  const session = old.json().data.session;
  expect((await bind("encounter-b", 1)).statusCode).toBe(200);
  const next = await start("encounter-b");
  expect(next.statusCode).toBe(200);
  const withdrawn = await app.inject({
    method: "POST",
    url: `/v1/encounters/encounter-a/clinical-scribe/sessions/${session.id}/actions`,
    headers: { ...headers, "idempotency-key": "withdraw-old-consent" },
    payload: { action: "WITHDRAW_CONSENT", expectedVersion: session.version },
  });
  expect(withdrawn.statusCode).toBe(200);
  expect(withdrawn.json().data.session.status).toBe("CONSENT_WITHDRAWN");
  const current = await app.inject({
    method: "GET",
    url: "/v1/clinical-scribe/capture-devices/current",
    headers,
  });
  expect(current.json().data.device.state).toBe("BUSY");
  expect(current.json().data.device.activeEncounterId).toBe("encounter-b");
  await app.close();
});
