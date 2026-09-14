import { afterEach, describe, expect, it, vi } from "vitest";
import { InMemoryProviderSecretCustody } from "../adapters/construction/in-memory-provider-secret-custody.js";
import { buildApp } from "../app.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

const apps: ReturnType<typeof buildApp>[] = [];
const wrappingKeyHex = "a".repeat(64);
const headers = {
  "x-tenant-id": "tenant-a",
  "x-clinic-id": "clinic-a",
  "x-correlation-id": "platform-admin-1",
};

function platformAdminPrincipal(
  overrides: Partial<AuthenticatedPrincipal> = {},
): AuthenticatedPrincipal {
  const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };
  return {
    id: "platform-admin-1",
    roleAssignments: [{ role: "PLATFORM_ADMIN", ...scope, active: true }],
    clinicMemberships: [{ ...scope, active: true }],
    clinicalQualifications: [],
    ...overrides,
  };
}

function resolverFor(
  principal: AuthenticatedPrincipal,
): PrincipalResolver {
  return { resolve: vi.fn().mockResolvedValue(principal) };
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map(async (app) => app.close()));
});

describe("Platform Admin provider secrets", () => {
  it("lets platform admin store iFlytek ASR and domestic DeepSeek keys without echoing them", async () => {
    const custody = new InMemoryProviderSecretCustody();
    const app = buildApp({
      principalResolver: resolverFor(platformAdminPrincipal()),
      providerSecretCustody: custody,
      providerSecretWrappingKeyHex: wrappingKeyHex,
    });
    apps.push(app);

    const asr = await app.inject({
      method: "POST",
      url: "/v1/platform-admin/provider-secrets",
      headers,
      payload: {
        kind: "ASR_TRANSCRIPTION",
        vendor: "IFLYTEK",
        appId: "synthetic1",
        apiKey: "synthetic-iflytek-key",
        apiSecret: "synthetic-iflytek-secret",
        processingRegion: "CN",
        assignClinicId: "clinic-a",
      },
    });
    expect(asr.statusCode).toBe(200);
    expect(asr.json().data).toMatchObject({
      kind: "ASR_TRANSCRIPTION",
      vendor: "IFLYTEK",
      configured: true,
      assigned: true,
      displayName: "科大讯飞 录音文件转写",
    });
    expect(JSON.stringify(asr.json())).not.toContain("synthetic-iflytek-secret");

    const llm = await app.inject({
      method: "POST",
      url: "/v1/platform-admin/provider-secrets",
      headers,
      payload: {
        kind: "LLM_NOTE_DRAFT",
        vendor: "DEEPSEEK",
        apiKey: "synthetic-deepseek-key",
        processingRegion: "CN",
        endpoint: "https://llm.example.cn/v1",
        model: "deepseek-chat",
        assignClinicId: "clinic-a",
      },
    });
    expect(llm.statusCode).toBe(200);
    expect(llm.json().data).toMatchObject({
      kind: "LLM_NOTE_DRAFT",
      vendor: "DEEPSEEK",
      configured: true,
      assigned: true,
      displayName: "DeepSeek",
    });
    expect(JSON.stringify(llm.json())).not.toContain("synthetic-deepseek-key");
  });

  it("rejects clinic admin, overseas OpenAI hosts and iFlytek-as-LLM on the platform write path", async () => {
    const custody = new InMemoryProviderSecretCustody();
    const clinicAdminApp = buildApp({
      principalResolver: resolverFor({
        id: "clinic-admin-1",
        roleAssignments: [
          {
            role: "CLINIC_ADMIN",
            tenantId: "tenant-a",
            clinicId: "clinic-a",
            active: true,
          },
        ],
        clinicMemberships: [
          { tenantId: "tenant-a", clinicId: "clinic-a", active: true },
        ],
        clinicalQualifications: [],
      }),
      providerSecretCustody: custody,
      providerSecretWrappingKeyHex: wrappingKeyHex,
    });
    apps.push(clinicAdminApp);
    const denied = await clinicAdminApp.inject({
      method: "POST",
      url: "/v1/platform-admin/provider-secrets",
      headers,
      payload: {
        kind: "ASR_TRANSCRIPTION",
        vendor: "IFLYTEK",
        appId: "synthetic1",
        apiKey: "synthetic-iflytek-key",
        apiSecret: "synthetic-iflytek-secret",
        processingRegion: "CN",
      },
    });
    expect(denied.statusCode).toBe(403);
    expect(denied.json().error.code).toBe("PLATFORM_ADMIN_ACCESS_FORBIDDEN");

    const app = buildApp({
      principalResolver: resolverFor(platformAdminPrincipal()),
      providerSecretCustody: custody,
      providerSecretWrappingKeyHex: wrappingKeyHex,
    });
    apps.push(app);
    const officialDeepSeek = await app.inject({
      method: "POST",
      url: "/v1/platform-admin/provider-secrets",
      headers,
      payload: {
        kind: "LLM_NOTE_DRAFT",
        vendor: "DEEPSEEK",
        apiKey: "synthetic-deepseek-key",
        processingRegion: "CN",
      },
    });
    expect(officialDeepSeek.statusCode).toBe(200);
    expect(officialDeepSeek.json().data).toMatchObject({
      kind: "LLM_NOTE_DRAFT",
      vendor: "DEEPSEEK",
      configured: true,
      displayName: "DeepSeek",
    });
    expect(JSON.stringify(officialDeepSeek.json())).not.toContain(
      "synthetic-deepseek-key",
    );

    const overseas = await app.inject({
      method: "POST",
      url: "/v1/platform-admin/provider-secrets",
      headers,
      payload: {
        kind: "LLM_NOTE_DRAFT",
        vendor: "OPENAI_COMPATIBLE",
        apiKey: "synthetic-openai-key",
        processingRegion: "CN",
        endpoint: "https://api.openai.com/v1",
      },
    });
    expect(overseas.statusCode).toBe(409);
    expect(overseas.json().error.code).toBe("OVERSEAS_PROCESSING_FORBIDDEN");
    expect(JSON.stringify(overseas.json())).not.toContain("synthetic-openai-key");

    const mismatched = await app.inject({
      method: "POST",
      url: "/v1/platform-admin/provider-secrets",
      headers,
      payload: {
        kind: "LLM_NOTE_DRAFT",
        vendor: "IFLYTEK",
        appId: "synthetic1",
        apiKey: "synthetic-iflytek-key",
        apiSecret: "synthetic-iflytek-secret",
        processingRegion: "CN",
      },
    });
    expect(mismatched.statusCode).toBe(409);
    expect(mismatched.json().error.code).toBe("KIND_VENDOR_MISMATCH");
  });

  it("rolls back when platform secret audit write fails", async () => {
    const custody = new InMemoryProviderSecretCustody();
    custody.failNextAudit = true;
    const app = buildApp({
      principalResolver: resolverFor(platformAdminPrincipal()),
      providerSecretCustody: custody,
      providerSecretWrappingKeyHex: wrappingKeyHex,
    });
    apps.push(app);
    const response = await app.inject({
      method: "POST",
      url: "/v1/platform-admin/provider-secrets",
      headers,
      payload: {
        kind: "ASR_TRANSCRIPTION",
        vendor: "IFLYTEK",
        appId: "synthetic1",
        apiKey: "synthetic-iflytek-key",
        apiSecret: "synthetic-iflytek-secret",
        processingRegion: "CN",
        assignClinicId: "clinic-a",
      },
    });
    expect(response.statusCode).toBe(503);
    expect(response.json().error.code).toBe("AUDIT_WRITE_FAILED");
    expect(
      await custody.hasConfiguredSecret(
        { tenantId: "tenant-a", clinicId: "clinic-a" },
        "ASR_TRANSCRIPTION",
      ),
    ).toBe(false);
  });

  it("does not let platform admin read patients", async () => {
    const search = vi.fn();
    const app = buildApp({
      principalResolver: resolverFor(platformAdminPrincipal()),
      providerSecretCustody: new InMemoryProviderSecretCustody(),
      providerSecretWrappingKeyHex: wrappingKeyHex,
      clinicalGateway: {
        searchPatientCandidates: search,
      } as unknown as ClinicalGateway,
    });
    apps.push(app);
    const response = await app.inject({
      method: "GET",
      url: "/v1/patients/search?name=synthetic",
      headers,
    });
    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe("CLINICAL_ACCESS_FORBIDDEN");
    expect(search).not.toHaveBeenCalled();
  });
});
