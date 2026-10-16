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
import type { AuthorizationService } from "../ports/authorization-service.js";
import { evaluateAuthorization } from "../domain/authorization.js";
import { AppError } from "../errors.js";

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
  actor = principal(),
  authorizationService?: AuthorizationService,
) {
  const sessions = new InMemoryClinicalScribeRepository();
  const capture = new InMemoryClinicalScribeCaptureRepository(sessions);
  const storage = new InMemoryEncryptedClinicalScribeStorage();
  const transcripts = new InMemoryClinicalScribeTranscriptRepository();
  const resolver = { resolve: vi.fn().mockResolvedValue(actor) };
  return {
    capture,
    sessions,
    resolver,
    app: buildApp({
      clinicalGateway: gateway(),
      principalResolver: resolver,
      authorizationService,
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

describe("ACI0412 historical APIs safely reconnected", () => {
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
      await app.inject({
        method: "POST",
        url: `/v1/clinical-scribe/capture-devices/${deviceId}/heartbeat`,
        headers,
        payload: { microphoneReady: true },
      });
      const bound = await app.inject({
        method: "POST",
        url: "/v1/clinical-scribe/capture-devices/active-encounter",
        headers,
        payload: {
          deviceId,
          expectedBindingVersion: 0,
          encounterId: "encounter-1",
          patientLabel: "测* · 门诊",
        },
      });
      expect(bound.statusCode).toBe(200);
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
                sessionId: session.id,
                encounterId: "encounter-1",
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
            sessionId: session.id,
            encounterId: "encounter-1",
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
      capture.failAudit = true;
      expect(
        (
          await app.inject({
            method: "GET",
            url: "/v1/clinical-scribe/capture-runs/current",
            headers,
          })
        ).statusCode,
      ).toBe(503);
      capture.failAudit = false;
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
      capture.failAudit = true;
      expect(
        (
          await app.inject({
            method: "POST",
            url: "/v1/clinical-scribe/capture-runs/stale-empty/release",
            headers,
            payload: { sessionId: session.id },
          })
        ).statusCode,
      ).toBe(503);
      capture.failAudit = false;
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

  it.each(["NURSE", "CLINIC_ADMIN", "PLATFORM_ADMIN"])(
    "does not expose the recovered routes to %s",
    async (role) => {
      const actor = principal();
      actor.roleAssignments[0]!.role = role as "DOCTOR";
      actor.clinicalQualifications = [];
      const { app } = testApp(actor);
      try {
        for (const request of [
          {
            method: "GET" as const,
            url: "/v1/clinical-scribe/capture-runs/current",
          },
          {
            method: "POST" as const,
            url: "/v1/clinical-scribe/capture-runs/stale-empty/release",
            payload: { sessionId: randomUUID() },
          },
        ])
          expect((await app.inject({ ...request, headers })).statusCode).toBe(
            403,
          );
      } finally {
        await app.close();
      }
    },
  );
  it("rejects body scope/actor overrides and unknown query fields", async () => {
    const { app } = testApp();
    try {
      expect(
        (
          await app.inject({
            method: "GET",
            url: "/v1/clinical-scribe/capture-runs/current?doctorId=other",
            headers,
          })
        ).statusCode,
      ).toBe(400);
      expect(
        (
          await app.inject({
            method: "POST",
            url: "/v1/clinical-scribe/capture-runs/stale-empty/release",
            headers,
            payload: { sessionId: randomUUID(), doctorId: "other" },
          })
        ).statusCode,
      ).toBe(400);
    } finally {
      await app.close();
    }
  });
  it.each(["no-session", "unqualified-doctor"])(
    "rejects %s before either capture repository action",
    async (kind) => {
      const actor = principal();
      if (kind === "unqualified-doctor") actor.clinicalQualifications = [];
      const { app, resolver, capture } = testApp(actor);
      if (kind === "no-session")
        resolver.resolve.mockRejectedValue(
          new AppError(401, "AUTHENTICATION_REQUIRED", "合成会话缺失", false),
        );
      const read = vi.spyOn(capture, "readActiveRun"),
        release = vi.spyOn(capture, "releaseStaleEmptyRun");
      try {
        for (const request of [
          {
            method: "GET" as const,
            url: "/v1/clinical-scribe/capture-runs/current",
          },
          {
            method: "POST" as const,
            url: "/v1/clinical-scribe/capture-runs/stale-empty/release",
            payload: { sessionId: randomUUID() },
          },
        ])
          expect((await app.inject({ ...request, headers })).statusCode).toBe(
            kind === "no-session" ? 401 : 403,
          );
        expect(read).not.toHaveBeenCalled();
        expect(release).not.toHaveBeenCalled();
      } finally {
        await app.close();
      }
    },
  );
  it("uses READ for metadata and separately enforces CONTROL before recovery", async () => {
    const authorize = vi.fn<AuthorizationService["authorize"]>((request) =>
      request.action === "CLINICAL_SCRIBE_CONTROL"
        ? { outcome: "DENY", reason: "ROLE_ASSIGNMENT_REQUIRED" }
        : evaluateAuthorization(request),
    );
    const { app, capture } = testApp(principal(), { authorize }),
      release = vi.spyOn(capture, "releaseStaleEmptyRun");
    try {
      expect(
        (
          await app.inject({
            method: "GET",
            url: "/v1/clinical-scribe/capture-runs/current",
            headers,
          })
        ).statusCode,
      ).toBe(200);
      expect(
        (
          await app.inject({
            method: "POST",
            url: "/v1/clinical-scribe/capture-runs/stale-empty/release",
            headers,
            payload: { sessionId: randomUUID() },
          })
        ).statusCode,
      ).toBe(403);
      expect(authorize.mock.calls.map(([request]) => request.action)).toEqual([
        "CLINICAL_SCRIBE_READ",
        "CLINICAL_SCRIBE_CONTROL",
      ]);
      expect(release).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });
  it("connects both unchanged frontend API functions to the real Fastify route and coordinator", async () => {
    vi.stubEnv("VITE_CLINIC_TENANT_ID", "tenant-a");
    vi.stubEnv("VITE_CLINIC_ID", "clinic-a");
    const { app } = testApp();
    vi.stubGlobal(
      "fetch",
      async (input: string | URL | Request, init?: RequestInit) => {
        const reply = await app.inject({
          method: (init?.method ?? "GET") as "GET" | "POST",
          url: String(input).replace(/^\/api/, ""),
          headers: init?.headers as Record<string, string>,
          ...(init?.body ? { payload: init.body as string } : {}),
        });
        return new Response(reply.body, {
          status: reply.statusCode,
          headers: { "Content-Type": "application/json" },
        });
      },
    );
    try {
      const client =
        await import("../../../../apps/doctor-web/src/api/clinic-api.js");
      expect(await client.getCurrentClinicalScribeCaptureRun()).toBeNull();
      await expect(
        client.releaseStaleEmptyClinicalScribeCapture(randomUUID()),
      ).rejects.toMatchObject({
        code: "CAPTURE_RECOVERY_NOT_READY",
        status: 409,
      });
    } finally {
      await app.close();
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });
  it.each([
    "CONSENT_WITHDRAWN",
    "DRAFT_READY",
    "INTERRUPTED",
    "SESSION_ONLY",
  ] as const)(
    "refuses to overwrite %s while the synthetic session read is pending",
    async (state) => {
      const sessions = new InMemoryClinicalScribeRepository();
      let enter!: () => void, finish!: () => void;
      const entered = new Promise<void>((r) => {
          enter = r;
        }),
        pending = new Promise<void>((r) => {
          finish = r;
        });
      const original = sessions.findScopedSession.bind(sessions);
      const reader = {
        findScopedSession: async (input: Parameters<typeof original>[0]) => {
          const snapshot = await original(input);
          enter();
          await pending;
          return snapshot;
        },
      };
      const capture = new InMemoryClinicalScribeCaptureRepository(reader),
        sessionId = randomUUID(),
        deviceId = randomUUID();
      const identity = {
        context: { tenantId: "tenant-a", clinicId: "clinic-a" },
        actor: { id: "doctor-1", role: "DOCTOR" as const },
        correlationId: "synthetic-drift",
        occurredAt: "2026-10-16T10:00:00.000Z",
      };
      await sessions.createSession({
        ...identity,
        sessionId,
        encounterId: "encounter-1",
        patientId: "patient-1",
        storageObjectRef: "synthetic-storage",
        idempotencyKey: sessionId,
        startedAt: identity.occurredAt,
        expiresAt: "2026-10-17T10:00:00.000Z",
        consent: {
          materialVersion: material.version,
          materialContentSha256: material.contentSha256,
          subject: "PATIENT",
          method: "VERBAL",
          confirmedAt: identity.occurredAt,
          explicitlyConfirmed: true,
        },
      });
      await sessions.transitionSession({
        ...identity,
        sessionId,
        encounterId: "encounter-1",
        action: "STOP",
        expectedVersion: 1,
        idempotencyKey: "stop-" + sessionId,
      });
      await capture.armDevice({ ...identity, deviceId });
      await capture.heartbeat({ ...identity, deviceId, microphoneReady: true });
      await capture.setActiveEncounter({
        ...identity,
        deviceId,
        expectedBindingVersion: 0,
        encounterId: "encounter-1",
        patientLabel: "测* · 门诊",
      });
      await capture.bindRun({
        ...identity,
        sessionId,
        deviceId,
        encounterId: "encounter-1",
      });
      await capture.updateRunState({
        ...identity,
        sessionId,
        encounterId: "encounter-1",
        state: "UPLOADING",
        auditEvent: "AUDIO_SEALED",
      });
      const releasing = capture.releaseStaleEmptyRun({
        ...identity,
        sessionId,
        occurredAt: "2026-10-16T10:02:00.000Z",
      });
      await entered;
      if (state === "SESSION_ONLY")
        await sessions.transitionSession({
          ...identity,
          sessionId,
          encounterId: "encounter-1",
          action: "WITHDRAW_CONSENT",
          expectedVersion: 2,
          idempotencyKey: "withdraw-" + sessionId,
        });
      else
        await capture.updateRunState({
          ...identity,
          sessionId,
          encounterId: "encounter-1",
          state,
          auditEvent: "CAPTURE_INTERRUPTED",
          ...(state === "INTERRUPTED"
            ? { failureCode: "CAPTURE_ENCOUNTER_CHANGED" as const }
            : {}),
        });
      finish();
      await expect(releasing).rejects.toMatchObject({
        code: "CAPTURE_RECOVERY_NOT_READY",
      });
      expect(
        await capture.readRun({
          ...identity,
          sessionId,
          encounterId: "encounter-1",
        }),
      ).toMatchObject({
        state: state === "SESSION_ONLY" ? "UPLOADING" : state,
      });
    },
  );
});
