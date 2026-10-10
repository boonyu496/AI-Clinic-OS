import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { InMemoryClinicalScribeCaptureRepository } from "../adapters/construction/in-memory-clinical-scribe-capture-repository.js";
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
    await coordinator.heartbeat({
      ...{ ...identity, deviceId },
      microphoneReady: true,
    });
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
    await coordinator.heartbeat({
      ...{ ...identity, deviceId },
      microphoneReady: true,
    });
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
    await coordinator.heartbeat({
      ...{ ...identity, deviceId: firstDevice },
      microphoneReady: true,
    });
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
});
