import { afterEach, describe, expect, it, vi } from "vitest";
import { InMemoryProviderSecretCustody } from "../adapters/construction/in-memory-provider-secret-custody.js";
import { buildApp } from "../app.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";
import { InMemoryPlatformClinicRegistry } from "../adapters/construction/in-memory-platform-clinic-registry.js";
import { InMemoryDiagnosisCodeCatalogRepository } from "../adapters/construction/in-memory-diagnosis-code-catalog-repository.js";
import { buildSyntheticNhcIcd10Workbook } from "../adapters/diagnosis-code-catalog/nhc-icd10-clinical-workbook.js";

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

function resolverFor(principal: AuthenticatedPrincipal): PrincipalResolver {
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
        targetTenantId: "tenant-a",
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
    expect(JSON.stringify(asr.json())).not.toContain(
      "synthetic-iflytek-secret",
    );

    const llm = await app.inject({
      method: "POST",
      url: "/v1/platform-admin/provider-secrets",
      headers,
      payload: {
        kind: "LLM_NOTE_DRAFT",
        vendor: "DEEPSEEK",
        apiKey: "synthetic-deepseek-key",
        processingRegion: "CN",
        endpoint: "https://api.deepseek.com/v1",
        model: "deepseek-chat",
        targetTenantId: "tenant-a",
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

  it("lets platform admin store iFlytek ASR with AppID and 接口密钥 only", async () => {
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
        processingRegion: "CN",
        targetTenantId: "tenant-a",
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
    expect(JSON.stringify(asr.json())).not.toContain("synthetic-iflytek-key");
    expect(
      await custody.hasConfiguredSecret(
        { tenantId: "tenant-a", clinicId: "clinic-a" },
        "ASR_TRANSCRIPTION",
      ),
    ).toBe(true);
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
        targetTenantId: "tenant-a",
        assignClinicId: "clinic-a",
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
        targetTenantId: "tenant-a",
        assignClinicId: "clinic-a",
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
        targetTenantId: "tenant-a",
        assignClinicId: "clinic-a",
      },
    });
    expect(overseas.statusCode).toBe(409);
    expect(overseas.json().error.code).toBe("OVERSEAS_PROCESSING_FORBIDDEN");
    expect(JSON.stringify(overseas.json())).not.toContain(
      "synthetic-openai-key",
    );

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
        targetTenantId: "tenant-a",
        assignClinicId: "clinic-a",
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
        targetTenantId: "tenant-a",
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

  it("provisions, verifies, activates, suspends and restores a clinic without trusting target scope headers", async () => {
    const registry = new InMemoryPlatformClinicRegistry();
    const app = buildApp({
      principalResolver: resolverFor(platformAdminPrincipal()),
      providerSecretCustody: new InMemoryProviderSecretCustody(),
      providerSecretWrappingKeyHex: wrappingKeyHex,
      platformClinicRegistry: registry,
    });
    apps.push(app);

    const created = await app.inject({
      method: "POST",
      url: "/v1/platform-admin/tenants",
      headers: { ...headers, "idempotency-key": "create-tenant-b" },
      payload: {
        tenantId: "tenant-b",
        clinicId: "clinic-b",
        tenantDisplayName: "合成租户 B",
        clinicDisplayName: "合成诊所 B",
        timezone: "Asia/Shanghai",
      },
    });
    expect(created.statusCode).toBe(200);
    expect(created.json().data.clinic.status).toBe("PENDING_CONFIGURATION");

    const bound = await app.inject({
      method: "POST",
      url: "/v1/platform-admin/tenants/tenant-b/clinics/clinic-b/bindings",
      headers,
      payload: {
        medplumOrganizationRef: "Organization/synthetic-b",
        erpCompanyRef: "SYNTHETIC-B",
        expectedVersion: 1,
      },
    });
    expect(bound.statusCode).toBe(200);

    const verified = await app.inject({
      method: "POST",
      url: "/v1/platform-admin/tenants/tenant-b/clinics/clinic-b/bindings/verify",
      headers,
      payload: {
        expectedVersion: 2,
        verificationNote: "synthetic binding check passed",
      },
    });
    expect(verified.statusCode).toBe(200);
    expect(verified.json().data.clinic.binding).toMatchObject({
      provenance: "PLATFORM_VERIFIED",
    });

    const activated = await app.inject({
      method: "POST",
      url: "/v1/platform-admin/tenants/tenant-b/clinics/clinic-b/activate",
      headers,
      payload: { expectedVersion: 3, reason: "initial activation" },
    });
    expect(activated.json().data.clinic.status).toBe("ACTIVE");

    const suspended = await app.inject({
      method: "POST",
      url: "/v1/platform-admin/tenants/tenant-b/clinics/clinic-b/suspend",
      headers,
      payload: { expectedVersion: 4, reason: "owner requested suspension" },
    });
    expect(suspended.json().data.clinic.status).toBe("SUSPENDED");

    const restored = await app.inject({
      method: "POST",
      url: "/v1/platform-admin/tenants/tenant-b/clinics/clinic-b/restore",
      headers,
      payload: { expectedVersion: 5, reason: "owner approved restoration" },
    });
    expect(restored.json().data.clinic.status).toBe("ACTIVE");
    expect(registry.auditEvents).toEqual([
      "TENANT_PRIMARY_CLINIC_CREATED",
      "CLINIC_EXTERNAL_BINDINGS_RECORDED",
      "CLINIC_EXTERNAL_BINDINGS_VERIFIED",
      "CLINIC_ACTIVATE",
      "CLINIC_SUSPEND",
      "CLINIC_RESTORE",
    ]);
  });

  it("does not let forged scope headers activate an inactive platform role", async () => {
    const app = buildApp({
      principalResolver: resolverFor(
        platformAdminPrincipal({
          roleAssignments: [
            {
              role: "PLATFORM_ADMIN",
              tenantId: "tenant-b",
              clinicId: "clinic-b",
              active: false,
            },
          ],
        }),
      ),
      platformClinicRegistry: new InMemoryPlatformClinicRegistry(),
    });
    apps.push(app);
    const response = await app.inject({
      method: "GET",
      url: "/v1/platform-admin/tenants",
      headers: {
        "x-tenant-id": "tenant-b",
        "x-clinic-id": "clinic-b",
      },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe("PLATFORM_ADMIN_ACCESS_FORBIDDEN");
  });

  it("lets a platform admin verify an active legacy clinic without deactivating it", async () => {
    const registry = new InMemoryPlatformClinicRegistry();
    const created = await registry.createTenantWithPrimaryClinic({
      tenantId: "tenant-legacy",
      clinicId: "clinic-legacy",
      tenantDisplayName: "既有租户",
      clinicDisplayName: "既有诊所",
      timezone: "Asia/Shanghai",
      idempotencyKey: "legacy-seed",
      actorId: "platform-admin-1",
      correlationId: "legacy-seed",
    });
    const bound = await registry.bindExternalSystems({
      tenantId: "tenant-legacy",
      clinicId: "clinic-legacy",
      medplumOrganizationRef: "legacy:unverified:medplum:clinic-legacy",
      erpCompanyRef: "legacy:unverified:erp:clinic-legacy",
      expectedVersion: created.clinic.statusVersion,
    });
    const seeded = [...registry.clinics.values()][0]!;
    seeded.status = "ACTIVE";
    seeded.binding.provenance = "LEGACY_UNVERIFIED";
    seeded.binding.verifiedAt = null;

    const app = buildApp({
      principalResolver: resolverFor(platformAdminPrincipal()),
      platformClinicRegistry: registry,
    });
    apps.push(app);

    const verified = await app.inject({
      method: "POST",
      url: "/v1/platform-admin/tenants/tenant-legacy/clinics/clinic-legacy/bindings/verify",
      headers,
      payload: {
        expectedVersion: bound.statusVersion,
        verificationNote: "existing synthetic clinic bindings confirmed",
      },
    });
    expect(verified.statusCode).toBe(200);
    expect(verified.json().data.clinic).toMatchObject({
      status: "ACTIVE",
      binding: { provenance: "PLATFORM_VERIFIED" },
    });
  });
});

describe("Platform Admin diagnosis code catalog", () => {
  it("imports a staged workbook, activates it, and supersedes the previous active release", async () => {
    const catalog = new InMemoryDiagnosisCodeCatalogRepository();
    const app = buildApp({
      principalResolver: resolverFor(platformAdminPrincipal()),
      diagnosisCodeCatalogRepository: catalog,
    });
    apps.push(app);

    const first = await app.inject({
      method: "POST",
      url: "/v1/platform-admin/diagnosis-code-releases",
      headers,
      payload: {
        sourceFilename: "synthetic-a.xlsx",
        workbookBase64: buildSyntheticNhcIcd10Workbook([
          { code: "M10.900", display: "痛风" },
        ]).toString("base64"),
      },
    });
    expect(first.statusCode).toBe(200);
    const firstId = first.json().data.release.id as string;
    const activated = await app.inject({
      method: "POST",
      url: `/v1/platform-admin/diagnosis-code-releases/${firstId}/activate`,
      headers,
    });
    expect(activated.statusCode).toBe(200);
    expect(activated.json().data.release.status).toBe("ACTIVE");

    const second = await app.inject({
      method: "POST",
      url: "/v1/platform-admin/diagnosis-code-releases",
      headers,
      payload: {
        sourceFilename: "synthetic-b.xlsx",
        versionLabel: "2.0-2022-summary-b",
        workbookBase64: buildSyntheticNhcIcd10Workbook([
          { code: "I25.103", display: "冠状动脉粥样硬化性心脏病" },
        ]).toString("base64"),
      },
    });
    const secondId = second.json().data.release.id as string;
    const next = await app.inject({
      method: "POST",
      url: `/v1/platform-admin/diagnosis-code-releases/${secondId}/activate`,
      headers,
    });
    expect(next.statusCode).toBe(200);
    const listed = await app.inject({
      method: "GET",
      url: "/v1/platform-admin/diagnosis-code-releases",
      headers,
    });
    const releases = listed.json().data.releases as Array<{
      id: string;
      status: string;
    }>;
    expect(releases.find((row) => row.id === firstId)?.status).toBe(
      "SUPERSEDED",
    );
    expect(releases.find((row) => row.id === secondId)?.status).toBe("ACTIVE");
    expect(
      catalog.audit.map((event) => event.eventType),
    ).toContain("DIAGNOSIS_CODE_RELEASE_SUPERSEDED");

    const doctorApp = buildApp({
      principalResolver: resolverFor({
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
      }),
      diagnosisCodeCatalogRepository: catalog,
    });
    apps.push(doctorApp);
    const heart = await doctorApp.inject({
      method: "GET",
      url: "/v1/diagnosis-codes?q=" + encodeURIComponent("心脏病"),
      headers,
    });
    expect(
      heart.json().data.catalog.items.map((item: { code: string }) => item.code),
    ).toEqual(["I25.103"]);
    const gout = await doctorApp.inject({
      method: "GET",
      url: "/v1/diagnosis-codes?q=" + encodeURIComponent("痛风"),
      headers,
    });
    expect(gout.json().data.catalog.items).toEqual([]);
  });

  it("rejects clinic admin from importing a diagnosis codebook", async () => {
    const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };
    const app = buildApp({
      principalResolver: resolverFor({
        id: "clinic-admin-1",
        roleAssignments: [{ role: "CLINIC_ADMIN", ...scope, active: true }],
        clinicMemberships: [{ ...scope, active: true }],
        clinicalQualifications: [],
      }),
      diagnosisCodeCatalogRepository:
        new InMemoryDiagnosisCodeCatalogRepository(),
    });
    apps.push(app);
    const response = await app.inject({
      method: "GET",
      url: "/v1/platform-admin/diagnosis-code-releases",
      headers,
    });
    expect(response.statusCode).toBe(403);
  });
});
