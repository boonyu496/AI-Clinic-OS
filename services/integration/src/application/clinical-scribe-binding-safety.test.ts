import { describe, it, expect } from "vitest";
import { ClinicalScribeCaptureCoordinator } from "./clinical-scribe-capture-coordinator.js";
import { InMemoryClinicalScribeCaptureRepository } from "../adapters/construction/in-memory-clinical-scribe-capture-repository.js";
const id = {
  context: { tenantId: "t", clinicId: "c" },
  actor: { id: "d", role: "DOCTOR" as const },
  correlationId: "probe",
  occurredAt: "2026-10-07T00:00:00Z",
};
async function setup() {
  const r = new InMemoryClinicalScribeCaptureRepository();
  await r.armDevice({ ...id, deviceId: "device" });
  await r.heartbeat({
    ...{ ...id, deviceId: "device" },
    microphoneReady: true,
  });
  await r.bindRun({
    ...id,
    deviceId: "device",
    encounterId: "a",
    sessionId: "a",
  });
  return r;
}
describe("ACI0311 binding safety regressions", () => {
  it("binding audit fails closed", async () => {
    const r = await setup();
    r.failAudit = true;
    await expect(
      r.setActiveEncounter({
        ...id,
        deviceId: "device",
        expectedBindingVersion: 0,
        encounterId: "b",
        patientLabel: "张*",
      }),
    ).rejects.toMatchObject({ code: "CLINICAL_SCRIBE_AUDIT_UNAVAILABLE" });
  });
  it("same encounter keeps busy", async () => {
    const r = await setup();
    await r.setActiveEncounter({
      ...id,
      deviceId: "device",
      expectedBindingVersion: 0,
      encounterId: "a",
      patientLabel: "张*",
    });
    expect((await r.readDevice(id))?.state).toBe("BUSY");
  });
  it("changed encounter does not send old START", async () => {
    const r = await setup();
    await r.setActiveEncounter({
      ...id,
      deviceId: "device",
      expectedBindingVersion: 0,
      encounterId: "b",
      patientLabel: "张*",
    });
    expect(
      (await r.heartbeat({ ...id, deviceId: "device" })).run,
    ).toBeUndefined();
  });
  it("new patient can explicitly start after switch", async () => {
    const r = await setup();
    await r.setActiveEncounter({
      ...id,
      deviceId: "device",
      expectedBindingVersion: 0,
      encounterId: "b",
      patientLabel: "张*",
    });
    await expect(
      r.bindRun({
        ...id,
        deviceId: "device",
        encounterId: "b",
        sessionId: "b",
      }),
    ).resolves.toMatchObject({ encounterId: "b" });
  });
});

describe("ACI0311 binding lifecycle", () => {
  async function armed() {
    const r = new InMemoryClinicalScribeCaptureRepository();
    await r.armDevice({ ...id, deviceId: "device" });
    await r.heartbeat({
      ...{ ...id, deviceId: "device" },
      microphoneReady: true,
    });
    return r;
  }
  const target = {
    ...id,
    deviceId: "device",
    expectedBindingVersion: 0,
    encounterId: "a",
    patientLabel: "张*",
  };
  it("CAS blocks stale competing writers without interrupting the current run", async () => {
    const r = await armed();
    await r.setActiveEncounter(target);
    await r.bindRun({
      ...id,
      deviceId: "device",
      encounterId: "a",
      sessionId: "a",
    });
    await expect(
      r.setActiveEncounter({ ...target, encounterId: "b" }),
    ).rejects.toMatchObject({ code: "CAPTURE_BINDING_CONFLICT" });
    expect(
      (await r.readRun({ ...id, encounterId: "a", sessionId: "a" }))?.state,
    ).toBe("STARTING");
  });
  it("neither PC updates nor label corrections refresh the phone lease", async () => {
    const r = await armed();
    await r.setActiveEncounter(target);
    await r.setActiveEncounter({
      ...target,
      expectedBindingVersion: 1,
      patientLabel: "李*",
      occurredAt: "2026-10-07T00:00:05Z",
    });
    expect(
      (await r.readDevice({ ...id, occurredAt: "2026-10-07T00:00:10Z" }))
        ?.state,
    ).toBe("OFFLINE");
    await expect(
      r.setActiveEncounter({
        ...target,
        expectedBindingVersion: 2,
        occurredAt: "2026-10-07T00:00:10Z",
      }),
    ).rejects.toMatchObject({ code: "CAPTURE_DEVICE_OFFLINE" });
  });
  it("clear binding permanently interrupts run, old resume and finalize fail closed", async () => {
    const r = await setup();
    await r.setActiveEncounter({ ...target, encounterId: "a" });
    await r.setActiveEncounter({
      ...id,
      deviceId: "device",
      expectedBindingVersion: 1,
    });
    expect(
      await r.readRun({ ...id, encounterId: "a", sessionId: "a" }),
    ).toMatchObject({
      state: "INTERRUPTED",
      failureCode: "CAPTURE_ENCOUNTER_CHANGED",
    });
    await expect(
      r.queueCommand({
        ...id,
        encounterId: "a",
        sessionId: "a",
        action: "RESUME",
        idempotencyKey: "old",
      }),
    ).rejects.toMatchObject({ code: "CAPTURE_ENCOUNTER_CHANGED" });
    const c = new ClinicalScribeCaptureCoordinator({ repository: r });
    await expect(
      c.finalize({
        ...id,
        encounterId: "a",
        sessionId: "a",
        deviceId: "device",
      }),
    ).rejects.toMatchObject({ code: "CAPTURE_ENCOUNTER_CHANGED" });
    expect(
      (await r.readRun({ ...id, encounterId: "a", sessionId: "a" }))?.state,
    ).toBe("INTERRUPTED");
  });
  it("old session acknowledgement with command version 1 cannot affect new session 1", async () => {
    const r = await setup();
    await r.setActiveEncounter({ ...target, encounterId: "b" });
    await r.bindRun({
      ...id,
      deviceId: "device",
      encounterId: "b",
      sessionId: "b",
    });
    const response = await r.heartbeat({
      ...id,
      deviceId: "device",
      acknowledgement: {
        sessionId: "a",
        encounterId: "a",
        commandVersion: 1,
        state: "RECORDING",
        activeRecordingMs: 500,
      },
    });
    expect(response.run).toMatchObject({
      sessionId: "b",
      state: "STARTING",
      activeRecordingMs: 0,
      acknowledgedCommandVersion: 0,
    });
    await expect(
      r.heartbeat({
        ...id,
        deviceId: "device",
        acknowledgement: {
          commandVersion: 1,
          state: "RECORDING",
          activeRecordingMs: 0,
        },
      }),
    ).rejects.toMatchObject({ code: "CAPTURE_CLIENT_UPDATE_REQUIRED" });
  });
  it("another clinic or doctor cannot change a device binding", async () => {
    const r = await armed();
    expect(
      await r.setActiveEncounter({
        ...target,
        context: { tenantId: "t", clinicId: "other" },
      }),
    ).toBeUndefined();
    expect(
      await r.setActiveEncounter({
        ...target,
        actor: { id: "other", role: "DOCTOR" },
      }),
    ).toBeUndefined();
    expect((await r.readDevice(id))?.activeEncounterId).toBeUndefined();
  });
  it("expiry of superseded audio cannot free a new busy device or restore old recording", async () => {
    const r = await setup();
    await r.setActiveEncounter({ ...target, encounterId: "b" });
    await r.bindRun({
      ...id,
      deviceId: "device",
      encounterId: "b",
      sessionId: "b",
    });
    await r.expireSessionChunks({
      ...id,
      actor: { id: "retention", role: "SYSTEM" },
      doctorId: "d",
      encounterId: "a",
      sessionId: "a",
    });
    expect((await r.readDevice(id))?.state).toBe("BUSY");
    expect(
      (await r.readRun({ ...id, encounterId: "a", sessionId: "a" }))
        ?.failureCode,
    ).toBe("CAPTURE_ENCOUNTER_CHANGED");
  });
});

it("withdrawal of superseded consent remains possible without freeing or commanding the new phone", async () => {
  const r = await setup();
  await r.setActiveEncounter({
    ...id,
    deviceId: "device",
    expectedBindingVersion: 0,
    encounterId: "b",
    patientLabel: "张*",
  });
  await r.bindRun({
    ...id,
    deviceId: "device",
    encounterId: "b",
    sessionId: "b",
  });
  const c = new ClinicalScribeCaptureCoordinator({ repository: r });
  const command = {
    ...id,
    encounterId: "a",
    sessionId: "a",
    action: "WITHDRAW_CONSENT" as const,
    idempotencyKey: "withdraw-old",
  };
  r.failAudit = true;
  await expect(c.queueCommand(command)).rejects.toMatchObject({
    statusCode: 503,
  });
  r.failAudit = false;
  expect((await c.queueCommand(command)).replayed).toBe(false);
  expect((await c.queueCommand(command)).replayed).toBe(true);
  expect((await r.readDevice(id))?.state).toBe("BUSY");
  const heartbeat = await r.heartbeat({ ...id, deviceId: "device" });
  expect(heartbeat.run).toMatchObject({ sessionId: "b", state: "STARTING" });
  expect(heartbeat.run?.command?.action).toBe("START");
  expect(
    await r.readRun({ ...id, encounterId: "a", sessionId: "a" }),
  ).toMatchObject({
    state: "INTERRUPTED",
    failureCode: "CAPTURE_ENCOUNTER_CHANGED",
  });
});
