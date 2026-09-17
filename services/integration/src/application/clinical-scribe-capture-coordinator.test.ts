import { createHash, randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { encodePcm16MonoWav } from "../adapters/asr/wav-audio.js";
import { InMemoryClinicalScribeCaptureRepository } from "../adapters/construction/in-memory-clinical-scribe-capture-repository.js";
import { AppError } from "../errors.js";
import { ClinicalScribeCaptureCoordinator } from "./clinical-scribe-capture-coordinator.js";

const context = { tenantId: "tenant-a", clinicId: "clinic-a" };
const actor = { id: "doctor-a", role: "DOCTOR" as const };
const identity = { context, actor, correlationId: "capture-test" };

describe("ClinicalScribeCaptureCoordinator", () => {
  it("persists a command timeout once instead of pretending the phone recorded", async () => {
    const repository = new InMemoryClinicalScribeCaptureRepository();
    const deviceId = randomUUID();
    const sessionId = randomUUID();
    let now = new Date("2026-09-16T00:00:00.000Z");
    const coordinator = new ClinicalScribeCaptureCoordinator({
      repository,
      now: () => now,
    });
    await coordinator.armDevice({ ...identity, deviceId });
    await coordinator.bindRun({
      ...identity,
      encounterId: "encounter-a",
      sessionId,
      deviceId,
    });

    now = new Date("2026-09-16T00:00:10.000Z");
    const run = await coordinator.readRun({
      ...identity,
      encounterId: "encounter-a",
      sessionId,
    });
    expect(run).toMatchObject({
      state: "INTERRUPTED",
      failureCode: "CAPTURE_COMMAND_TIMEOUT",
      activeRecordingMs: 0,
    });
    expect(
      repository.auditEvents.filter((event) => event === "CAPTURE_INTERRUPTED"),
    ).toHaveLength(1);
    await coordinator.readRun({
      ...identity,
      encounterId: "encounter-a",
      sessionId,
    });
    expect(
      repository.auditEvents.filter((event) => event === "CAPTURE_INTERRUPTED"),
    ).toHaveLength(1);
  });

  it("replays an old command without replacing the newer desired command", async () => {
    const repository = new InMemoryClinicalScribeCaptureRepository();
    const deviceId = randomUUID();
    const sessionId = randomUUID();
    const coordinator = new ClinicalScribeCaptureCoordinator({
      repository,
      now: () => new Date("2026-09-16T00:00:00.000Z"),
    });
    await coordinator.armDevice({ ...identity, deviceId });
    await coordinator.bindRun({
      ...identity,
      encounterId: "encounter-a",
      sessionId,
      deviceId,
    });
    await coordinator.heartbeat({
      ...identity,
      deviceId,
      acknowledgement: {
        commandVersion: 1,
        state: "RECORDING",
        activeRecordingMs: 1_000,
      },
    });
    await coordinator.queueCommand({
      ...identity,
      encounterId: "encounter-a",
      sessionId,
      action: "PAUSE",
      idempotencyKey: "pause-key",
    });
    const resumed = await coordinator.queueCommand({
      ...identity,
      encounterId: "encounter-a",
      sessionId,
      action: "RESUME",
      idempotencyKey: "resume-key",
    });
    const replay = await coordinator.queueCommand({
      ...identity,
      encounterId: "encounter-a",
      sessionId,
      action: "PAUSE",
      idempotencyKey: "pause-key",
    });
    expect(replay.replayed).toBe(true);
    expect(replay.run.command).toEqual(resumed.run.command);
  });

  it("does not let another phone replace an active doctor's device", async () => {
    const repository = new InMemoryClinicalScribeCaptureRepository();
    const firstDevice = randomUUID();
    const coordinator = new ClinicalScribeCaptureCoordinator({ repository });
    await coordinator.armDevice({ ...identity, deviceId: firstDevice });
    await coordinator.bindRun({
      ...identity,
      encounterId: "encounter-a",
      sessionId: randomUUID(),
      deviceId: firstDevice,
    });
    await expect(
      coordinator.armDevice({ ...identity, deviceId: randomUUID() }),
    ).rejects.toMatchObject({ code: "CAPTURE_SESSION_EXISTS" });
  });

  it("hides a stale patient dock after the phone goes offline", async () => {
    const repository = new InMemoryClinicalScribeCaptureRepository();
    const deviceId = randomUUID();
    let now = new Date("2026-09-16T00:00:00.000Z");
    const coordinator = new ClinicalScribeCaptureCoordinator({
      repository,
      now: () => now,
    });
    await coordinator.armDevice({ ...identity, deviceId });
    await coordinator.setActiveEncounter({
      ...identity,
      encounterId: "encounter-a",
      patientLabel: "患者甲",
    });
    now = new Date("2026-09-16T00:00:10.000Z");
    await expect(coordinator.readDevice({ ...identity })).resolves.toEqual({
      id: deviceId,
      state: "OFFLINE",
      lastHeartbeatAt: "2026-09-16T00:00:00.000Z",
      observedAt: "2026-09-16T00:00:10.000Z",
    });
  });

  it("binds an encounter only after the phone has armed", async () => {
    const repository = new InMemoryClinicalScribeCaptureRepository();
    const deviceId = randomUUID();
    const coordinator = new ClinicalScribeCaptureCoordinator({
      repository,
      now: () => new Date("2026-09-16T00:00:00.000Z"),
    });
    await expect(
      coordinator.setActiveEncounter({
        ...identity,
        encounterId: "encounter-a",
        patientLabel: "患者甲",
      }),
    ).resolves.toBeUndefined();
    await coordinator.armDevice({ ...identity, deviceId });
    await expect(
      coordinator.setActiveEncounter({
        ...identity,
        encounterId: "encounter-a",
        patientLabel: "患者甲",
      }),
    ).resolves.toMatchObject({
      id: deviceId,
      state: "READY",
      activeEncounterId: "encounter-a",
      activePatientLabel: "患者甲",
    });
  });

  it("lets the same phone start a new run after the previous capture was interrupted", async () => {
    const repository = new InMemoryClinicalScribeCaptureRepository();
    const deviceId = randomUUID();
    const firstSession = randomUUID();
    const coordinator = new ClinicalScribeCaptureCoordinator({
      repository,
      now: () => new Date("2026-09-16T00:00:00.000Z"),
    });
    await coordinator.armDevice({ ...identity, deviceId });
    await coordinator.bindRun({
      ...identity,
      encounterId: "encounter-a",
      sessionId: firstSession,
      deviceId,
    });
    await repository.updateRunState({
      ...identity,
      encounterId: "encounter-a",
      sessionId: firstSession,
      occurredAt: "2026-09-16T00:00:01.000Z",
      state: "INTERRUPTED",
      failureCode: "CAPTURE_COMMAND_TIMEOUT",
      auditEvent: "CAPTURE_INTERRUPTED",
    });
    await expect(
      coordinator.bindRun({
        ...identity,
        encounterId: "encounter-a",
        sessionId: randomUUID(),
        deviceId,
      }),
    ).resolves.toMatchObject({
      deviceId,
      state: "STARTING",
    });
  });

  it("marks a non-retryable extract failure as FAILED so a new recording can start", async () => {
    const repository = new InMemoryClinicalScribeCaptureRepository();
    const deviceId = randomUUID();
    const sessionId = randomUUID();
    const coordinator = new ClinicalScribeCaptureCoordinator({
      repository,
      sessionRepository: {
        findScopedSession: async () => ({
          id: sessionId,
          storageObjectRef: "scribe-audio-ref",
        }),
      } as never,
      audioStorage: {
        writeSessionAudio: async () => undefined,
      } as never,
      transcriptService: {
        transcribeStoppedSession: async () => {
          throw new AppError(
            503,
            "ASR_REJECTED",
            "语音转写不可用，请继续手工记录。",
            false,
          );
        },
        generateNoteDraft: async () => undefined,
      } as never,
      now: () => new Date("2026-09-16T00:00:00.000Z"),
    });
    await coordinator.armDevice({ ...identity, deviceId });
    await coordinator.bindRun({
      ...identity,
      encounterId: "encounter-a",
      sessionId,
      deviceId,
    });
    await coordinator.heartbeat({
      ...identity,
      deviceId,
      acknowledgement: {
        commandVersion: 1,
        state: "RECORDING",
        activeRecordingMs: 1_000,
      },
    });
    const wav = encodePcm16MonoWav(new Float32Array(16_000), 16_000);
    await coordinator.writeChunk({
      ...identity,
      encounterId: "encounter-a",
      sessionId,
      deviceId,
      sequence: 0,
      durationMs: 1_000,
      contentSha256: createHash("sha256").update(wav).digest("hex"),
      bytes: wav,
    });
    await coordinator.queueCommand({
      ...identity,
      encounterId: "encounter-a",
      sessionId,
      action: "STOP",
      idempotencyKey: "stop-extract",
    });
    await coordinator.heartbeat({
      ...identity,
      deviceId,
      acknowledgement: {
        commandVersion: 2,
        state: "UPLOADING",
        activeRecordingMs: 1_000,
      },
    });
    await expect(
      coordinator.finalize({
        ...identity,
        encounterId: "encounter-a",
        sessionId,
        deviceId,
      }),
    ).rejects.toMatchObject({ code: "ASR_REJECTED" });
    await expect(
      repository.readRun({
        ...identity,
        encounterId: "encounter-a",
        sessionId,
        occurredAt: "2026-09-16T00:00:00.000Z",
      }),
    ).resolves.toMatchObject({ state: "FAILED" });
    await expect(
      coordinator.bindRun({
        ...identity,
        encounterId: "encounter-a",
        sessionId: randomUUID(),
        deviceId,
      }),
    ).resolves.toMatchObject({ state: "STARTING" });
  });

  it("heartbeat prefers a live STARTING run over a leftover interrupted command", async () => {
    const repository = new InMemoryClinicalScribeCaptureRepository();
    const deviceId = randomUUID();
    const firstSession = randomUUID();
    const secondSession = randomUUID();
    const coordinator = new ClinicalScribeCaptureCoordinator({
      repository,
      now: () => new Date("2026-09-16T00:00:00.000Z"),
    });
    await coordinator.armDevice({ ...identity, deviceId });
    await coordinator.bindRun({
      ...identity,
      encounterId: "encounter-a",
      sessionId: firstSession,
      deviceId,
    });
    await repository.updateRunState({
      ...identity,
      encounterId: "encounter-a",
      sessionId: firstSession,
      occurredAt: "2026-09-16T00:00:00.000Z",
      state: "INTERRUPTED",
      failureCode: "CAPTURE_COMMAND_TIMEOUT",
      auditEvent: "CAPTURE_INTERRUPTED",
    });
    await coordinator.bindRun({
      ...identity,
      encounterId: "encounter-a",
      sessionId: secondSession,
      deviceId,
    });
    const beat = await coordinator.heartbeat({
      ...identity,
      deviceId,
    });
    expect(beat.run).toMatchObject({
      sessionId: secondSession,
      state: "STARTING",
      command: { action: "START", sessionId: secondSession, version: 1 },
    });
  });

  it("keeps STOP pending when a RECORDING keep-alive uses the new command version", async () => {
    const repository = new InMemoryClinicalScribeCaptureRepository();
    const deviceId = randomUUID();
    const sessionId = randomUUID();
    const coordinator = new ClinicalScribeCaptureCoordinator({
      repository,
      now: () => new Date("2026-09-16T00:00:00.000Z"),
    });
    await coordinator.armDevice({ ...identity, deviceId });
    await coordinator.bindRun({
      ...identity,
      encounterId: "encounter-a",
      sessionId,
      deviceId,
    });
    await coordinator.heartbeat({
      ...identity,
      deviceId,
      acknowledgement: {
        commandVersion: 1,
        state: "RECORDING",
        activeRecordingMs: 1_000,
      },
    });
    await coordinator.queueCommand({
      ...identity,
      encounterId: "encounter-a",
      sessionId,
      action: "STOP",
      idempotencyKey: "stop-while-recording",
    });
    const beat = await coordinator.heartbeat({
      ...identity,
      deviceId,
      acknowledgement: {
        commandVersion: 2,
        state: "RECORDING",
        activeRecordingMs: 1_500,
      },
    });
    expect(beat.run).toMatchObject({
      state: "RECORDING",
      command: { action: "STOP", version: 2 },
    });
  });
});
