import { describe, expect, it, vi } from "vitest";
import { InMemoryClinicalScribeRepository } from "../adapters/construction/in-memory-clinical-scribe-repository.js";
import { InMemoryClinicalScribeTranscriptRepository } from "../adapters/construction/in-memory-clinical-scribe-transcript-repository.js";
import { InMemoryEncryptedClinicalScribeStorage } from "../adapters/construction/in-memory-encrypted-clinical-scribe-storage.js";
import { FixedClinicalScribeConsentMaterialProvider } from "../adapters/construction/fixed-clinical-scribe-consent-material.js";
import { SyntheticFakeAsrBatchTranscriptionProvider } from "../adapters/asr/synthetic-fake-asr-batch-transcription-provider.js";
import { SyntheticFakeScribeNoteDraftGenerator } from "../adapters/scribe/synthetic-fake-scribe-note-draft-generator.js";
import { InMemoryProviderSecretCustody } from "../adapters/construction/in-memory-provider-secret-custody.js";
import { buildApp } from "../app.js";
import {
  consentMaterialContentHash,
  type ApprovedConsentMaterial,
} from "../domain/clinical-scribe.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";

const consentText =
  "测试专用：我已知晓本次问诊将录音，仅用于验证录音会话控制，并可随时暂停、停止或撤回同意。";

const material: ApprovedConsentMaterial = {
  version: "test-consent-v1",
  displayText: consentText,
  contentSha256: consentMaterialContentHash(consentText),
  approvedAt: "2026-09-06T09:00:00.000Z",
  status: "APPROVED",
  syntheticTestOnly: true,
};

const headers = {
  "x-tenant-id": "tenant-a",
  "x-clinic-id": "clinic-a",
  "idempotency-key": "scribe-request-1",
};

function principal(
  role: "DOCTOR" | "NURSE" = "DOCTOR",
): AuthenticatedPrincipal {
  const qualification = role === "DOCTOR" ? "PHYSICIAN" : "REGISTERED_NURSE";
  return {
    id: `${role.toLowerCase()}-1`,
    roleAssignments: [
      { role, tenantId: "tenant-a", clinicId: "clinic-a", active: true },
    ],
    clinicMemberships: [
      { tenantId: "tenant-a", clinicId: "clinic-a", active: true },
    ],
    clinicalQualifications: [
      {
        type: qualification,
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
      startedAt: "2026-09-06T09:00:00.000Z",
    }),
  } as unknown as ClinicalGateway;
}

function appWith(options?: {
  actor?: AuthenticatedPrincipal;
  consentMaterial?: ApprovedConsentMaterial;
  repository?: InMemoryClinicalScribeRepository;
  storage?: InMemoryEncryptedClinicalScribeStorage;
  transcripts?: InMemoryClinicalScribeTranscriptRepository;
  asr?: ConstructorParameters<
    typeof SyntheticFakeAsrBatchTranscriptionProvider
  >[0];
  generator?: SyntheticFakeScribeNoteDraftGenerator;
  providerSecretCustody?: InMemoryProviderSecretCustody;
}) {
  return buildApp({
    clinicalGateway: gateway(),
    principalResolver: {
      resolve: vi.fn().mockResolvedValue(options?.actor ?? principal()),
    },
    clinicalScribeRepository:
      options?.repository ?? new InMemoryClinicalScribeRepository(),
    clinicalScribeConsentMaterialProvider:
      new FixedClinicalScribeConsentMaterialProvider(options?.consentMaterial),
    clinicalScribeAudioStorage:
      options?.storage ?? new InMemoryEncryptedClinicalScribeStorage(),
    ...(options?.transcripts
      ? { clinicalScribeTranscriptRepository: options.transcripts }
      : {}),
    ...(options?.asr
      ? {
          asrBatchTranscriptionProvider:
            new SyntheticFakeAsrBatchTranscriptionProvider(options.asr),
        }
      : {}),
    ...(options?.generator
      ? { scribeNoteDraftGenerator: options.generator }
      : {}),
    ...(options?.providerSecretCustody
      ? { providerSecretCustody: options.providerSecretCustody }
      : {}),
  });
}

describe("ACI-0117 clinical scribe routes", () => {
  it("keeps the real runtime capability explicitly closed when no provider is wired", async () => {
    const app = buildApp({
      clinicalGateway: gateway(),
      principalResolver: { resolve: vi.fn().mockResolvedValue(principal()) },
    });
    const response = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-1/clinical-scribe/capability",
      headers,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().data.capability).toEqual({
      state: "UNAVAILABLE_CONSENT_MATERIAL",
      mode: "MANUAL_WORKFLOW_ONLY",
      manualDraftAllowed: true,
      material: null,
    });
    await app.close();
  });

  it("reports runtime unavailable when approved consent material is absent", async () => {
    const app = appWith();
    const response = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-1/clinical-scribe/capability",
      headers,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().data.capability).toEqual({
      state: "UNAVAILABLE_CONSENT_MATERIAL",
      mode: "MANUAL_WORKFLOW_ONLY",
      manualDraftAllowed: true,
      material: null,
    });
    await app.close();
  });

  it("returns only approved display material when capability is ready", async () => {
    const app = appWith({ consentMaterial: material });
    const response = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-1/clinical-scribe/capability",
      headers,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().data.capability).toEqual({
      state: "READY",
      mode: "NORMAL",
      manualDraftAllowed: true,
      material: {
        version: material.version,
        displayText: material.displayText,
        contentSha256: material.contentSha256,
        syntheticTestOnly: true,
      },
    });
    await app.close();
  });

  it("rejects a nurse even when the nurse has an active qualification", async () => {
    const app = appWith({
      actor: principal("NURSE"),
      consentMaterial: material,
    });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-1/clinical-scribe/sessions",
      headers,
      payload: {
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

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({
      error: { code: "PERMISSION_DENIED" },
    });
    await app.close();
  });

  it("starts idempotently and never exposes patient or storage identifiers", async () => {
    const app = appWith({ consentMaterial: material });
    const payload = {
      consent: {
        materialVersion: material.version,
        materialContentSha256: material.contentSha256,
        subject: "PATIENT",
        method: "VERBAL",
        confirmedAt: new Date().toISOString(),
        explicitlyConfirmed: true,
      },
    };
    const first = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-1/clinical-scribe/sessions",
      headers,
      payload,
    });
    const replay = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-1/clinical-scribe/sessions",
      headers,
      payload,
    });

    expect(first.statusCode).toBe(200);
    expect(first.json().data).toMatchObject({
      replayed: false,
      session: { status: "RECORDING", storageState: "READY", version: 1 },
    });
    expect(replay.json().data).toMatchObject({
      replayed: true,
      session: { id: first.json().data.session.id },
    });
    expect(JSON.stringify(first.json())).not.toContain("patient-1");
    expect(JSON.stringify(first.json())).not.toContain("storageObjectRef");
    await app.close();
  });

  it("withdraws consent, deletes storage, and leaves an append-only audit trail", async () => {
    const repository = new InMemoryClinicalScribeRepository();
    const storage = new InMemoryEncryptedClinicalScribeStorage();
    const app = appWith({ consentMaterial: material, repository, storage });
    const started = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-1/clinical-scribe/sessions",
      headers,
      payload: {
        consent: {
          materialVersion: material.version,
          materialContentSha256: material.contentSha256,
          subject: "PATIENT",
          method: "WRITTEN",
          confirmedAt: new Date().toISOString(),
          explicitlyConfirmed: true,
        },
      },
    });
    const session = started.json().data.session;
    const withdrawn = await app.inject({
      method: "POST",
      url: `/v1/encounters/encounter-1/clinical-scribe/sessions/${session.id}/actions`,
      headers: { ...headers, "idempotency-key": "scribe-withdraw-1" },
      payload: { action: "WITHDRAW_CONSENT", expectedVersion: session.version },
    });

    expect(withdrawn.statusCode).toBe(200);
    expect(withdrawn.json().data.session).toMatchObject({
      status: "CONSENT_WITHDRAWN",
      storageState: "DELETED",
    });
    expect(storage.containerCount()).toBe(0);
    expect(repository.auditEvents.map((event) => event.action)).toEqual([
      "SESSION_STARTED",
      "CONSENT_WITHDRAWN",
      "STORAGE_DELETED",
    ]);
    await app.close();
  });

  it("fails closed and compensates storage when the start audit write fails", async () => {
    const repository = new InMemoryClinicalScribeRepository();
    repository.failAudit = true;
    const storage = new InMemoryEncryptedClinicalScribeStorage();
    const app = appWith({ consentMaterial: material, repository, storage });
    const response = await app.inject({
      method: "POST",
      url: "/v1/encounters/encounter-1/clinical-scribe/sessions",
      headers,
      payload: {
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

    expect(response.statusCode).toBe(503);
    expect(storage.containerCount()).toBe(0);
    await app.close();
  });
});

const asrResult = {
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
      uncertainty: "NONE" as const,
    },
    {
      startMs: 1_500,
      endMs: 4_000,
      text: "药名听辨不确定，需人工核对。",
      confidence: 0.42,
      uncertainty: "LOW_CONFIDENCE" as const,
    },
  ],
};

async function startAndStop(app: ReturnType<typeof buildApp>) {
  const started = await app.inject({
    method: "POST",
    url: "/v1/encounters/encounter-1/clinical-scribe/sessions",
    headers,
    payload: {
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
  const session = started.json().data.session;
  await app.inject({
    method: "POST",
    url: `/v1/encounters/encounter-1/clinical-scribe/sessions/${session.id}/actions`,
    headers: { ...headers, "idempotency-key": "scribe-stop-1" },
    payload: { action: "STOP", expectedVersion: session.version },
  });
  return session.id as string;
}

describe("ACI-0119 transcript and working-layer draft routes", () => {
  it("requires and replays a stable idempotency key for audited audio upload", async () => {
    const storage = new InMemoryEncryptedClinicalScribeStorage();
    const app = appWith({ consentMaterial: material, storage });
    const sessionId = await startAndStop(app);
    const request = {
      method: "POST" as const,
      url: `/v1/encounters/encounter-1/clinical-scribe/sessions/${sessionId}/audio`,
      payload: {
        contentType: "audio/webm",
        fileName: "session.webm",
        base64: Buffer.from([1, 2, 3]).toString("base64"),
      },
    };
    const missingKey = await app.inject({
      ...request,
      headers: {
        "x-tenant-id": "tenant-a",
        "x-clinic-id": "clinic-a",
      },
    });
    expect(missingKey.statusCode).toBe(400);

    const first = await app.inject({
      ...request,
      headers: { ...headers, "idempotency-key": "audio-upload-0001" },
    });
    expect(first.statusCode).toBe(200);
    expect(first.json().data.replayed).toBe(false);
    const replay = await app.inject({
      ...request,
      headers: { ...headers, "idempotency-key": "audio-upload-0001" },
    });
    expect(replay.statusCode).toBe(200);
    expect(replay.json().data.replayed).toBe(true);
    expect(storage.uploadAuditEvents).toHaveLength(1);
    await app.close();
  });

  it("fails closed to MANUAL_WORKFLOW when runtime ASR is locked", async () => {
    const transcripts = new InMemoryClinicalScribeTranscriptRepository();
    const app = appWith({ consentMaterial: material, transcripts });
    const sessionId = await startAndStop(app);
    const response = await app.inject({
      method: "POST",
      url: `/v1/encounters/encounter-1/clinical-scribe/sessions/${sessionId}/transcript`,
      headers: { ...headers, "idempotency-key": "transcribe-1" },
      payload: { durationMs: 4_000, contentType: "audio/wav" },
    });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: { code: "ASR_UNAVAILABLE" },
    });
    expect(JSON.stringify(response.json())).not.toContain("患者陈述");
    await app.close();
  });

  it("labels a speaker and generates a DRAFT_AI_GENERATED note without confirming it", async () => {
    const transcripts = new InMemoryClinicalScribeTranscriptRepository();
    const app = appWith({
      consentMaterial: material,
      transcripts,
      asr: asrResult,
      generator: new SyntheticFakeScribeNoteDraftGenerator(),
    });
    const sessionId = await startAndStop(app);
    const ingested = await app.inject({
      method: "POST",
      url: `/v1/encounters/encounter-1/clinical-scribe/sessions/${sessionId}/transcript`,
      headers: { ...headers, "idempotency-key": "transcribe-1" },
      payload: { durationMs: 4_000, contentType: "audio/wav" },
    });
    const spanId = ingested.json().data.transcript.spans[0].id;
    const labeled = await app.inject({
      method: "POST",
      url: `/v1/encounters/encounter-1/clinical-scribe/sessions/${sessionId}/transcript/spans/${spanId}/speaker`,
      headers,
      payload: { speaker: "PATIENT", expectedVersion: 1 },
    });
    const draft = await app.inject({
      method: "POST",
      url: `/v1/encounters/encounter-1/clinical-scribe/sessions/${sessionId}/note-draft`,
      headers: { ...headers, "idempotency-key": "scribe-draft-1" },
      payload: {},
    });

    expect(ingested.statusCode).toBe(200);
    expect(ingested.json().data.transcript.spans[0].speaker).toBe("UNKNOWN");
    expect(labeled.json().data.transcript.spans[0].speaker).toBe("PATIENT");
    expect(draft.statusCode).toBe(200);
    expect(draft.json().data.noteDraft).toMatchObject({
      formalState: "DRAFT_AI_GENERATED",
      draftOnly: true,
    });
    expect(JSON.stringify(draft.json())).not.toContain("CLINICIAN_CONFIRMED");
    expect(JSON.stringify(ingested.json())).not.toContain("patient-1");
    await app.close();
  });

  it("returns degraded manual workflow status when storage or material is unavailable", async () => {
    const app = appWith();
    const response = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-1/clinical-scribe/capability",
      headers,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.capability).toMatchObject({
      state: "UNAVAILABLE_CONSENT_MATERIAL",
      mode: "MANUAL_WORKFLOW_ONLY",
      manualDraftAllowed: true,
      material: null,
    });
    await app.close();
  });

  it("keeps capability fail-closed when custody is wired without an ASR secret", async () => {
    const app = appWith({
      consentMaterial: material,
      providerSecretCustody: new InMemoryProviderSecretCustody(),
    });
    const response = await app.inject({
      method: "GET",
      url: "/v1/encounters/encounter-1/clinical-scribe/capability",
      headers,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.capability).toEqual({
      state: "UNAVAILABLE_PROVIDER_SECRET",
      mode: "MANUAL_WORKFLOW_ONLY",
      manualDraftAllowed: true,
      material: null,
    });
    await app.close();
  });

  it("deletes the encrypted container after a successful synthetic transcript", async () => {
    const storage = new InMemoryEncryptedClinicalScribeStorage();
    const transcripts = new InMemoryClinicalScribeTranscriptRepository();
    const app = appWith({
      consentMaterial: material,
      storage,
      transcripts,
      asr: asrResult,
    });
    const sessionId = await startAndStop(app);
    expect(storage.containerCount()).toBe(1);
    const ingested = await app.inject({
      method: "POST",
      url: `/v1/encounters/encounter-1/clinical-scribe/sessions/${sessionId}/transcript`,
      headers: { ...headers, "idempotency-key": "transcribe-delete-1" },
      payload: { durationMs: 4_000, contentType: "audio/wav" },
    });
    expect(ingested.statusCode).toBe(200);
    expect(ingested.json().data.transcript.spans[1]).toMatchObject({
      uncertainty: "LOW_CONFIDENCE",
    });
    expect(storage.containerCount()).toBe(0);
    await app.close();
  });

  it("enforces DOCTOR permission and allows audio deletion once stopped", async () => {
    const storage = new InMemoryEncryptedClinicalScribeStorage();
    const repository = new InMemoryClinicalScribeRepository();
    const app = appWith({
      consentMaterial: material,
      storage,
      repository,
    });

    const sessionId = await startAndStop(app);
    expect(storage.containerCount()).toBe(1);

    // Non-doctor (nurse) is forbidden
    const nurseApp = appWith({
      actor: principal("NURSE"),
      consentMaterial: material,
      storage,
      repository,
    });
    const forbidden = await nurseApp.inject({
      method: "POST",
      url: `/v1/encounters/encounter-1/clinical-scribe/sessions/${sessionId}/delete-audio`,
      headers,
    });
    expect(forbidden.statusCode).toBe(403);
    await nurseApp.close();

    // Doctor can delete stopped audio
    const deleted = await app.inject({
      method: "POST",
      url: `/v1/encounters/encounter-1/clinical-scribe/sessions/${sessionId}/delete-audio`,
      headers,
    });
    expect(deleted.statusCode).toBe(200);
    expect(deleted.json().data.session).toMatchObject({
      id: sessionId,
      storageState: "DELETED",
    });
    expect(storage.containerCount()).toBe(0);

    // Zero audio content or private key leakage in response
    const jsonText = JSON.stringify(deleted.json());
    expect(jsonText).not.toContain("ciphertext");
    expect(jsonText).not.toContain("patient-1");

    await app.close();
  });
});

it("ACI0360 segment history is scoped and denies a nurse without the scribe-read qualification", async () => {
  const doctorApp = appWith();
  const response = await doctorApp.inject({
    method: "GET",
    url: "/v1/encounters/encounter-1/clinical-scribe/sessions",
    headers,
  });
  expect(response.statusCode).toBe(200);
  expect(response.json().data.sessions).toEqual([]);
  await doctorApp.close();
  const nurseApp = appWith({ actor: principal("NURSE") });
  const denied = await nurseApp.inject({
    method: "GET",
    url: "/v1/encounters/encounter-1/clinical-scribe/sessions",
    headers,
  });
  expect(denied.statusCode).toBe(403);
  await nurseApp.close();
});
