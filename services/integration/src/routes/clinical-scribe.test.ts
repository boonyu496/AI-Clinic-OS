import { describe, expect, it, vi } from "vitest";
import { InMemoryClinicalScribeRepository } from "../adapters/construction/in-memory-clinical-scribe-repository.js";
import { InMemoryEncryptedClinicalScribeStorage } from "../adapters/construction/in-memory-encrypted-clinical-scribe-storage.js";
import { FixedClinicalScribeConsentMaterialProvider } from "../adapters/construction/fixed-clinical-scribe-consent-material.js";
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
