import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { FixedClinicalScribeConsentMaterialProvider } from "../adapters/construction/fixed-clinical-scribe-consent-material.js";
import { InMemoryClinicalScribeCaptureRepository } from "../adapters/construction/in-memory-clinical-scribe-capture-repository.js";
import { InMemoryClinicalScribeRepository } from "../adapters/construction/in-memory-clinical-scribe-repository.js";
import { InMemoryEncryptedClinicalScribeStorage } from "../adapters/construction/in-memory-encrypted-clinical-scribe-storage.js";
import { InMemoryProviderSecretCustody } from "../adapters/construction/in-memory-provider-secret-custody.js";
import { consentMaterialContentHash } from "../domain/clinical-scribe.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import { ClinicalScribeApplicationService } from "./clinical-scribe-application-service.js";

const now = new Date("2026-09-06T10:00:00.000Z");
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
  correlationId: "corr-1",
};
const consent = {
  materialVersion: material.version,
  materialContentSha256: material.contentSha256,
  subject: "PATIENT" as const,
  method: "VERBAL" as const,
  confirmedAt: "2026-09-06T09:55:00.000Z",
  explicitlyConfirmed: true as const,
};

function gateway(patientId = "patient-1"): ClinicalGateway {
  return {
    async checkReady() {},
    async getEncounter() {
      return {
        id: "enc-1",
        patientId,
        status: "in-progress",
        startedAt: "2026-09-06T09:00:00.000Z",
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

function fixture(
  options: {
    materialConfigured?: boolean;
    providerSecretCustody?: InMemoryProviderSecretCustody;
    sessionIds?: string[];
  } = {},
) {
  let clock = now;
  const ids = [...(options.sessionIds ?? ["session-1"])];
  const repository = new InMemoryClinicalScribeRepository();
  const storage = new InMemoryEncryptedClinicalScribeStorage();
  const captureRepository = new InMemoryClinicalScribeCaptureRepository();
  const service = new ClinicalScribeApplicationService({
    clinicalGateway: gateway(),
    repository,
    consentMaterialProvider: new FixedClinicalScribeConsentMaterialProvider(
      options.materialConfigured === false ? undefined : material,
    ),
    audioStorage: storage,
    captureRepository,
    ...(options.providerSecretCustody
      ? { providerSecretCustody: options.providerSecretCustody }
      : {}),
    now: () => clock,
    newId: () => ids.shift() ?? "session-overflow",
  });
  return {
    repository,
    storage,
    captureRepository,
    service,
    setNow(value: Date) {
      clock = value;
    },
  };
}

describe("ClinicalScribeApplicationService", () => {
  it("keeps recording unavailable when custody is wired but ASR secret is missing", async () => {
    const custody = new InMemoryProviderSecretCustody();
    const { service } = fixture({ providerSecretCustody: custody });
    await expect(
      service.getCapability({
        context: identity.context,
        encounterId: identity.encounterId,
      }),
    ).resolves.toEqual({
      state: "UNAVAILABLE_PROVIDER_SECRET",
      mode: "MANUAL_WORKFLOW_ONLY",
      manualDraftAllowed: true,
      material: null,
    });
    await expect(
      service.startSession({
        ...identity,
        idempotencyKey: "start-key-0001",
        consent,
      }),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: "CLINICAL_SCRIBE_PROVIDER_SECRET_UNCONFIGURED",
    });
  });

  it("keeps recording unavailable when approved consent material is absent", async () => {
    const { service } = fixture({ materialConfigured: false });
    await expect(
      service.getCapability({
        context: identity.context,
        encounterId: identity.encounterId,
      }),
    ).resolves.toEqual({
      state: "UNAVAILABLE_CONSENT_MATERIAL",
      mode: "MANUAL_WORKFLOW_ONLY",
      manualDraftAllowed: true,
      material: null,
    });
    await expect(
      service.startSession({
        ...identity,
        idempotencyKey: "start-key-0001",
        consent,
      }),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: "CLINICAL_SCRIBE_CONSENT_MATERIAL_UNAVAILABLE",
    });
  });

  it("starts only with exact consent and creates a 24-hour encrypted container", async () => {
    const { repository, storage, service } = fixture();
    const result = await service.startSession({
      ...identity,
      idempotencyKey: "start-key-0001",
      consent,
    });
    expect(result).toMatchObject({
      replayed: false,
      session: {
        id: "session-1",
        patientId: "patient-1",
        status: "RECORDING",
        storageState: "READY",
        version: 1,
        expiresAt: "2026-09-07T10:00:00.000Z",
      },
    });
    expect(storage.hasContainer(result.session.storageObjectRef)).toBe(true);
    expect(repository.auditEvents).toEqual([
      expect.objectContaining({
        action: "SESSION_STARTED",
        correlationId: "corr-1",
      }),
    ]);
  });

  it("replays the same start idempotency key without allocating another container", async () => {
    const { storage, service } = fixture();
    const input = {
      ...identity,
      idempotencyKey: "start-key-0001",
      consent,
    };
    const first = await service.startSession(input);
    const replay = await service.startSession({
      ...input,
      correlationId: "corr-2",
    });
    expect(replay.replayed).toBe(true);
    expect(replay.session.id).toBe(first.session.id);
    expect(storage.containerCount()).toBe(1);
  });

  it("allows a new recording after the current visit session has stopped", async () => {
    const { service } = fixture({ sessionIds: ["session-1", "session-2"] });
    const first = await service.startSession({
      ...identity,
      idempotencyKey: "start-key-0001",
      consent,
    });
    await service.transitionSession({
      ...identity,
      sessionId: first.session.id,
      action: "STOP",
      expectedVersion: 1,
      idempotencyKey: "stop-key-0001",
    });
    const second = await service.startSession({
      ...identity,
      idempotencyKey: "start-key-0002",
      consent,
    });
    expect(second).toMatchObject({
      replayed: false,
      session: { id: "session-2", status: "RECORDING" },
    });
  });

  it("rejects a second start while a recording is still open", async () => {
    const { service } = fixture({ sessionIds: ["session-1", "session-2"] });
    await service.startSession({
      ...identity,
      idempotencyKey: "start-key-0001",
      consent,
    });
    await expect(
      service.startSession({
        ...identity,
        idempotencyKey: "start-key-0002",
        consent,
      }),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: "CLINICAL_SCRIBE_SESSION_EXISTS",
    });
  });

  it("removes the allocated container when transactional audit fails", async () => {
    const { repository, storage, service } = fixture();
    repository.failAudit = true;
    await expect(
      service.startSession({
        ...identity,
        idempotencyKey: "start-key-0001",
        consent,
      }),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: "CLINICAL_SCRIBE_AUDIT_UNAVAILABLE",
    });
    expect(storage.containerCount()).toBe(0);
  });

  it("enforces versioned pause/resume/stop transitions", async () => {
    const { service } = fixture();
    const started = await service.startSession({
      ...identity,
      idempotencyKey: "start-key-0001",
      consent,
    });
    const paused = await service.transitionSession({
      ...identity,
      sessionId: started.session.id,
      action: "PAUSE",
      expectedVersion: 1,
      idempotencyKey: "pause-key-0001",
    });
    expect(paused.session).toMatchObject({ status: "PAUSED", version: 2 });
    await expect(
      service.transitionSession({
        ...identity,
        sessionId: started.session.id,
        action: "STOP",
        expectedVersion: 1,
        idempotencyKey: "stop-key-0001",
      }),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: "CLINICAL_SCRIBE_VERSION_CONFLICT",
    });
  });

  it("fails closed on upload audit failure and replays a successful upload", async () => {
    const { storage, service } = fixture();
    const started = await service.startSession({
      ...identity,
      idempotencyKey: "start-key-0001",
      consent,
    });
    await service.transitionSession({
      ...identity,
      sessionId: started.session.id,
      action: "STOP",
      expectedVersion: 1,
      idempotencyKey: "stop-key-0001",
    });
    const before = Buffer.from(
      storage.inspectEncryptedContainer(started.session.storageObjectRef)
        .ciphertext,
    );
    const upload = {
      ...identity,
      sessionId: started.session.id,
      idempotencyKey: "audio-upload-key-0001",
      bytes: new Uint8Array([1, 2, 3]),
      contentType: "audio/webm",
      fileName: "session.webm",
    };
    storage.failAudit = true;
    await expect(service.uploadSessionAudio(upload)).rejects.toMatchObject({
      statusCode: 503,
      code: "CLINICAL_SCRIBE_AUDIT_UNAVAILABLE",
    });
    expect(
      storage.inspectEncryptedContainer(started.session.storageObjectRef)
        .ciphertext,
    ).toEqual(before);
    storage.failAudit = false;
    await expect(service.uploadSessionAudio(upload)).resolves.toEqual({
      replayed: false,
    });
    await expect(service.uploadSessionAudio(upload)).resolves.toEqual({
      replayed: true,
    });
    expect(storage.uploadAuditEvents).toHaveLength(1);
  });

  it("deletes the encrypted container when consent is withdrawn", async () => {
    const { repository, storage, service } = fixture();
    const started = await service.startSession({
      ...identity,
      idempotencyKey: "start-key-0001",
      consent,
    });
    const withdrawn = await service.transitionSession({
      ...identity,
      sessionId: started.session.id,
      action: "WITHDRAW_CONSENT",
      expectedVersion: 1,
      idempotencyKey: "withdraw-key-0001",
    });
    expect(withdrawn.session).toMatchObject({
      status: "CONSENT_WITHDRAWN",
      storageState: "DELETED",
    });
    expect(storage.hasContainer(started.session.storageObjectRef)).toBe(false);
    expect(repository.auditEvents.map((event) => event.action)).toEqual([
      "SESSION_STARTED",
      "CONSENT_WITHDRAWN",
      "STORAGE_DELETED",
    ]);
  });

  it("marks deletion pending and reports a visible failure", async () => {
    const { repository, storage, service } = fixture();
    const started = await service.startSession({
      ...identity,
      idempotencyKey: "start-key-0001",
      consent,
    });
    storage.failDelete = true;
    await expect(
      service.transitionSession({
        ...identity,
        sessionId: started.session.id,
        action: "WITHDRAW_CONSENT",
        expectedVersion: 1,
        idempotencyKey: "withdraw-key-0001",
      }),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: "CLINICAL_SCRIBE_DELETION_PENDING",
    });
    storage.failDelete = false;
    const session = await repository.readCurrentSession({
      ...identity,
      correlationId: "corr-read",
    });
    expect(session).toMatchObject({
      status: "CONSENT_WITHDRAWN",
      storageState: "DELETION_PENDING",
    });
  });

  it("claims and deletes encrypted containers after the 24-hour expiry", async () => {
    const { repository, storage, service, setNow } = fixture();
    const started = await service.startSession({
      ...identity,
      idempotencyKey: "start-key-0001",
      consent,
    });
    setNow(new Date("2026-09-07T10:00:01.000Z"));

    await expect(
      service.deleteExpiredSessions({ correlationId: "retention-run-1" }),
    ).resolves.toEqual({ claimed: 1, deleted: 1, pending: 0 });
    expect(storage.hasContainer(started.session.storageObjectRef)).toBe(false);
    const expired = await repository.readCurrentSession({
      ...identity,
      correlationId: "corr-read-expired",
    });
    expect(expired).toMatchObject({
      status: "STOPPED",
      storageState: "DELETED",
      version: 2,
    });
    expect(repository.auditEvents.map((event) => event.action)).toContain(
      "SESSION_EXPIRED",
    );
  });

  it("expires chunks from an interrupted capture with the claimed session", async () => {
    const { repository, storage, captureRepository, service, setNow } =
      fixture();
    const started = await service.startSession({
      ...identity,
      idempotencyKey: "start-key-0001",
      consent,
    });
    const sessionId = started.session.id;
    const deviceId = "capture-device-1";
    const captureInput = {
      ...identity,
      encounterId: identity.encounterId,
      sessionId,
      deviceId,
      occurredAt: now.toISOString(),
    };
    await captureRepository.armDevice(captureInput);
    await captureRepository.heartbeat({
      ...captureInput,
      microphoneReady: true,
    });
    await captureRepository.bindRun(captureInput);
    await captureRepository.heartbeat({
      ...captureInput,
      acknowledgement: {
        commandVersion: 1,
        state: "RECORDING",
        activeRecordingMs: 0,
      },
    });
    const bytes = Uint8Array.from([1, 2, 3, 4]);
    await captureRepository.writeChunk({
      ...captureInput,
      manifest: {
        sequence: 0,
        durationMs: 1000,
        byteLength: bytes.byteLength,
        contentSha256: createHash("sha256").update(bytes).digest("hex"),
      },
      bytes,
    });
    await captureRepository.heartbeat({
      ...captureInput,
      acknowledgement: {
        commandVersion: 1,
        state: "INTERRUPTED",
        activeRecordingMs: 1000,
      },
    });
    expect(await captureRepository.readChunks(captureInput)).toHaveLength(1);

    setNow(new Date("2026-09-07T10:00:01.000Z"));
    await expect(
      service.deleteExpiredSessions({ correlationId: "retention-chunks-1" }),
    ).resolves.toEqual({ claimed: 1, deleted: 1, pending: 0 });
    expect(await captureRepository.readChunks(captureInput)).toHaveLength(0);
    expect(await captureRepository.readRun(captureInput)).toMatchObject({
      state: "FAILED",
      failureCode: "CAPTURE_AUDIO_DELETED",
    });
    expect(storage.hasContainer(started.session.storageObjectRef)).toBe(false);
    expect(captureRepository.auditEvents).toContain("CAPTURE_CHUNKS_DELETED");
    expect(repository.auditEvents.map((event) => event.action)).toContain(
      "STORAGE_DELETED",
    );
    await expect(
      captureRepository.writeChunk({
        ...captureInput,
        manifest: {
          sequence: 1,
          durationMs: 1000,
          byteLength: bytes.byteLength,
          contentSha256: createHash("sha256").update(bytes).digest("hex"),
        },
        bytes,
      }),
    ).rejects.toMatchObject({ code: "CAPTURE_CHUNK_NOT_ALLOWED" });
  });

  it("keeps audio and chunks pending when capture deletion audit fails", async () => {
    const { repository, storage, captureRepository, service, setNow } =
      fixture();
    const started = await service.startSession({
      ...identity,
      idempotencyKey: "start-key-0001",
      consent,
    });
    const captureInput = {
      ...identity,
      sessionId: started.session.id,
      deviceId: "capture-device-2",
      occurredAt: now.toISOString(),
    };
    await captureRepository.armDevice(captureInput);
    await captureRepository.heartbeat({
      ...captureInput,
      microphoneReady: true,
    });
    await captureRepository.bindRun(captureInput);
    await captureRepository.heartbeat({
      ...captureInput,
      acknowledgement: {
        commandVersion: 1,
        state: "RECORDING",
        activeRecordingMs: 0,
      },
    });
    const bytes = Uint8Array.from([5, 6, 7]);
    await captureRepository.writeChunk({
      ...captureInput,
      manifest: {
        sequence: 0,
        durationMs: 1000,
        byteLength: bytes.byteLength,
        contentSha256: createHash("sha256").update(bytes).digest("hex"),
      },
      bytes,
    });
    captureRepository.failAudit = true;
    setNow(new Date("2026-09-07T10:00:01.000Z"));

    await expect(
      service.deleteExpiredSessions({ correlationId: "retention-audit-fail" }),
    ).resolves.toEqual({ claimed: 1, deleted: 0, pending: 1 });
    expect(storage.hasContainer(started.session.storageObjectRef)).toBe(true);
    expect(await captureRepository.readChunks(captureInput)).toHaveLength(1);
    expect(await captureRepository.readRun(captureInput)).toMatchObject({
      state: "RECORDING",
    });
    expect(await repository.readCurrentSession(identity)).toMatchObject({
      storageState: "DELETION_PENDING",
    });

    captureRepository.failAudit = false;
    await expect(
      service.deleteExpiredSessions({ correlationId: "retention-audit-retry" }),
    ).resolves.toEqual({ claimed: 1, deleted: 1, pending: 0 });
  });

  it("keeps a failed expiry deletion visible for reconciliation", async () => {
    const { repository, storage, service, setNow } = fixture();
    await service.startSession({
      ...identity,
      idempotencyKey: "start-key-0001",
      consent,
    });
    storage.failDelete = true;
    setNow(new Date("2026-09-07T10:00:01.000Z"));

    await expect(
      service.deleteExpiredSessions({ correlationId: "retention-run-2" }),
    ).resolves.toEqual({ claimed: 1, deleted: 0, pending: 1 });
    const expired = await repository.readCurrentSession({
      ...identity,
      correlationId: "corr-read-pending",
    });
    expect(expired).toMatchObject({
      status: "STOPPED",
      storageState: "DELETION_PENDING",
    });
    expect(repository.auditEvents).toContainEqual(
      expect.objectContaining({
        action: "STORAGE_DELETE_FAILED",
        failureCode: "CLINICAL_SCRIBE_RETENTION_DELETE_FAILED",
      }),
    );
    storage.failDelete = false;
    await expect(
      service.deleteExpiredSessions({ correlationId: "retention-run-3" }),
    ).resolves.toEqual({ claimed: 1, deleted: 1, pending: 0 });
  });

  it("rejects active audio deletion while recording is active", async () => {
    const { storage, service } = fixture();
    const started = await service.startSession({
      ...identity,
      idempotencyKey: "start-key-0001",
      consent,
    });
    await expect(
      service.deleteSessionAudio({
        ...identity,
        sessionId: started.session.id,
      }),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: "AUDIO_DELETION_NOT_ALLOWED",
    });
    expect(storage.hasContainer(started.session.storageObjectRef)).toBe(true);
  });

  it("allows a clinician to actively delete audio once stopped and records audit", async () => {
    const { repository, storage, service } = fixture();
    const started = await service.startSession({
      ...identity,
      idempotencyKey: "start-key-0001",
      consent,
    });
    await service.transitionSession({
      ...identity,
      sessionId: started.session.id,
      action: "STOP",
      expectedVersion: 1,
      idempotencyKey: "stop-key-0001",
    });

    const deleted = await service.deleteSessionAudio({
      ...identity,
      sessionId: started.session.id,
    });
    expect(deleted.storageState).toBe("DELETED");
    expect(storage.hasContainer(started.session.storageObjectRef)).toBe(false);
    expect(repository.auditEvents).toContainEqual(
      expect.objectContaining({
        action: "STORAGE_DELETED",
        outcome: "SUCCEEDED",
        sessionId: started.session.id,
      }),
    );

    // Idempotent: repeated call succeeds immediately without trying to double-delete
    const secondCall = await service.deleteSessionAudio({
      ...identity,
      sessionId: started.session.id,
    });
    expect(secondCall.storageState).toBe("DELETED");
  });

  it("marks session as DELETION_PENDING when active deletion fails", async () => {
    const { repository, storage, service } = fixture();
    const started = await service.startSession({
      ...identity,
      idempotencyKey: "start-key-0001",
      consent,
    });
    await service.transitionSession({
      ...identity,
      sessionId: started.session.id,
      action: "STOP",
      expectedVersion: 1,
      idempotencyKey: "stop-key-0001",
    });

    storage.failDelete = true;
    await expect(
      service.deleteSessionAudio({
        ...identity,
        sessionId: started.session.id,
      }),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: "CLINICAL_SCRIBE_STORAGE_DELETE_FAILED",
    });

    const pending = await repository.readCurrentSession({
      ...identity,
      correlationId: "corr-check-pending",
    });
    expect(pending).toMatchObject({
      storageState: "DELETION_PENDING",
    });
    expect(repository.auditEvents).toContainEqual(
      expect.objectContaining({
        action: "STORAGE_DELETE_FAILED",
        outcome: "FAILED",
        failureCode: "CLINICAL_SCRIBE_STORAGE_DELETE_FAILED",
      }),
    );
  });
});
