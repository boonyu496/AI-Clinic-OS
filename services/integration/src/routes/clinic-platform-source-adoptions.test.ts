import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InMemoryClinicPlatformSourceAdoptionStore } from "../adapters/construction/in-memory-clinic-platform-source-adoption-store.js";
import { buildApp } from "../app.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import type { PlatformProductInstructionVersionSnapshot } from "../domain/clinic-platform-product-instruction-adoption.js";
import type { PlatformKnowledgeSourceVersion } from "../domain/platform-knowledge-source.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

const apps: ReturnType<typeof buildApp>[] = [];
const ROLE = "PractitionerRole/doctor-adoption";
const SHA = "a".repeat(64);
const PRODUCT_BODY = "ACI0484_ROUTE_PRODUCT_FIXTURE_BODY";
const PRODUCT_SHA = createHash("sha256")
  .update(PRODUCT_BODY, "utf8")
  .digest("hex");
const NOW = new Date("2026-10-21T12:00:00.000Z");

function readyProduct(): PlatformProductInstructionVersionSnapshot {
  return {
    referenceId: "ref-product-1",
    versionId: "ver-product-1",
    contentSha256: PRODUCT_SHA,
    approvalNumber: "国药准字H00000001",
    genericName: "假设通用名（单元测试）",
    dosageForm: "片剂",
    strength: "10mg",
    manufacturer: "假设生产企业（单元测试）",
    versionLabel: "aci0484-assumed-v1",
    instructionText: PRODUCT_BODY,
    sourceKind: "PRODUCT_INSTRUCTION",
    licenseKind: "FIRST_PARTY_LICENSED",
    licenseScope: "PLATFORM_SHARED",
    licenseReference: "license://assumed-first-party/product-v1",
    licenseStatus: "AUTHORIZED",
    validUntil: "2027-01-01T00:00:00.000Z",
    reviewStatus: "APPROVED",
    publicationStatus: "ACTIVE",
    sourceUri: "https://example.invalid/docs/product-v1",
    sourceLocator: "ch.1/p.1",
    importedBy: "importer-a",
    reviewedBy: "independent-reviewer",
    reviewedAt: "2026-09-01T00:00:00.000Z",
    currentlyEligible: true,
    identityContentSha256: null,
  };
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map(async (app) => app.close()));
});

function readySource(): PlatformKnowledgeSourceVersion {
  return {
    sourceId: "src-pharma-1",
    versionId: "ver-pharma-1",
    sourceKind: "PHARMACOPOEIA",
    title: "假设药典元数据（单元测试）",
    publisher: "AI Clinic OS assumed first-party unit fixture",
    versionLabel: "aci0482-assumed-v1",
    effectiveDate: "2026-01-01",
    validUntil: "2027-01-01T00:00:00.000Z",
    applicability: "假设单元测试出处元数据，不替代法定正文或剂量",
    contentSha256: SHA,
    chapter: "通则",
    pageOrParagraph: "p.1",
    sourceUrl: "https://example.invalid/docs/pharmacopoeia-v1",
    licenseKind: "FIRST_PARTY_LICENSED",
    licenseScope: "PLATFORM_SHARED",
    licenseReference: "license://assumed-first-party/v1",
    licenseStatus: "AUTHORIZED",
    reviewStatus: "APPROVED",
    publicationStatus: "ACTIVE",
    importedBy: "importer-a",
    reviewedBy: "independent-reviewer",
    reviewedAt: "2026-09-01T00:00:00.000Z",
    currentlyEligible: true,
    isSyntheticTestOnly: false,
  };
}

function doctor(
  clinicId: string,
  overrides: Partial<AuthenticatedPrincipal> = {},
): PrincipalResolver {
  const scope = { tenantId: "ten-adoption", clinicId };
  const principal: AuthenticatedPrincipal = {
    id: `doctor-${clinicId}`,
    roleAssignments: [{ role: "DOCTOR", ...scope, active: true }],
    clinicMemberships: [{ ...scope, active: true }],
    clinicalQualifications: [
      {
        type: "PHYSICIAN",
        ...scope,
        active: true,
        practitionerReference: ROLE,
      },
    ],
    ...overrides,
  };
  return { resolve: vi.fn().mockResolvedValue(principal) };
}

function nurse(clinicId: string): PrincipalResolver {
  const scope = { tenantId: "ten-adoption", clinicId };
  const principal: AuthenticatedPrincipal = {
    id: `nurse-${clinicId}`,
    roleAssignments: [{ role: "NURSE", ...scope, active: true }],
    clinicMemberships: [{ ...scope, active: true }],
    clinicalQualifications: [
      {
        type: "REGISTERED_NURSE",
        ...scope,
        active: true,
        practitionerReference: "PractitionerRole/nurse-1",
      },
    ],
  };
  return { resolve: vi.fn().mockResolvedValue(principal) };
}

function clinicAdmin(clinicId: string): PrincipalResolver {
  const scope = { tenantId: "ten-adoption", clinicId };
  const principal: AuthenticatedPrincipal = {
    id: `admin-${clinicId}`,
    roleAssignments: [{ role: "CLINIC_ADMIN", ...scope, active: true }],
    clinicMemberships: [{ ...scope, active: true }],
    clinicalQualifications: [],
  };
  return { resolve: vi.fn().mockResolvedValue(principal) };
}

function appWith(
  store: InMemoryClinicPlatformSourceAdoptionStore,
  principalResolver: PrincipalResolver,
) {
  const app = buildApp({
    clinicPlatformSourceAdoptionStore: store,
    principalResolver,
    now: () => NOW,
  });
  apps.push(app);
  return app;
}

describe("clinic platform source adoptions routes", () => {
  it("lets physician ADOPT/list A kinds and product versions; rejects nurse/admin", async () => {
    const store = new InMemoryClinicPlatformSourceAdoptionStore();
    store.seedPlatformSources([readySource()]);
    store.seedProductInstructionVersions([readyProduct()]);
    const app = appWith(store, doctor("cli-a"));

    const adopted = await app.inject({
      method: "POST",
      url: "/v1/clinic/platform-source-adoptions",
      headers: {
        "x-tenant-id": "ten-adoption",
        "x-clinic-id": "cli-a",
        "idempotency-key": "adopt-cli-a-001",
      },
      payload: {
        catalogKind: "PLATFORM_PHARMACOPOEIA",
        sourceId: "src-pharma-1",
        versionId: "ver-pharma-1",
        contentSha256: SHA,
        decision: "ADOPT",
        expectedStatus: "PENDING",
        expectedRevision: 0,
        applicability: "成人门诊参考",
      },
    });
    expect(adopted.statusCode).toBe(200);
    const body = adopted.json();
    expect(body.data.currentDecision.status).toBe("ADOPTED");
    expect(body.data.clinicalSuggestionsEnabled).toBe(false);
    expect(body.data.currentDecision.practitionerReference).toBe(ROLE);
    expect(body.data.notice).toMatch(/不是签署/);

    const listed = await app.inject({
      method: "GET",
      url: "/v1/clinic/platform-source-adoptions",
      headers: {
        "x-tenant-id": "ten-adoption",
        "x-clinic-id": "cli-a",
      },
    });
    expect(listed.statusCode).toBe(200);
    expect(listed.json().data.adoptions).toHaveLength(1);

    const productVersions = await app.inject({
      method: "GET",
      url: "/v1/clinic/platform-source-adoptions/product-instruction-versions",
      headers: {
        "x-tenant-id": "ten-adoption",
        "x-clinic-id": "cli-a",
      },
    });
    expect(productVersions.statusCode).toBe(200);
    const versionBody = productVersions.json().data;
    expect(versionBody.clinicalSuggestionsEnabled).toBe(false);
    expect(versionBody.isPatientRecord).toBe(false);
    expect(versionBody.versions).toHaveLength(1);
    expect(versionBody.versions[0].versionId).toBe("ver-product-1");
    expect(versionBody.versions[0].contentSha256).toBe(PRODUCT_SHA);
    expect(versionBody.versions[0]).not.toHaveProperty("instructionText");
    expect(versionBody.versions[0]).not.toHaveProperty("licenseReference");

    const productAdopt = await app.inject({
      method: "POST",
      url: "/v1/clinic/platform-source-adoptions",
      headers: {
        "x-tenant-id": "ten-adoption",
        "x-clinic-id": "cli-a",
        "idempotency-key": "adopt-product-001",
      },
      payload: {
        catalogKind: "PLATFORM_PRODUCT_INSTRUCTION",
        sourceId: "ref-product-1",
        versionId: "ver-product-1",
        contentSha256: PRODUCT_SHA,
        decision: "ADOPT",
        expectedStatus: "PENDING",
        expectedRevision: 0,
        applicability: "产品说明书本诊所参考",
      },
    });
    expect(productAdopt.statusCode).toBe(200);
    expect(productAdopt.json().data.currentDecision.status).toBe("ADOPTED");
    expect(
      productAdopt.json().data.currentDecision.clinicalSuggestionsEnabled,
    ).toBe(false);

    const illegalKind = await app.inject({
      method: "POST",
      url: "/v1/clinic/platform-source-adoptions",
      headers: {
        "x-tenant-id": "ten-adoption",
        "x-clinic-id": "cli-a",
        "idempotency-key": "adopt-unknown-001",
      },
      payload: {
        catalogKind: "PLATFORM_UNKNOWN_KIND",
        sourceId: "x",
        versionId: "y",
        contentSha256: SHA,
        decision: "ADOPT",
        expectedStatus: "PENDING",
        expectedRevision: 0,
        applicability: "非法类别",
      },
    });
    expect(illegalKind.statusCode).toBe(400);
    expect(illegalKind.json().error.code).toBe(
      "PLATFORM_SOURCE_ADOPTION_UNSUPPORTED_KIND",
    );

    const nurseApp = appWith(store, nurse("cli-a"));
    const nurseDenied = await nurseApp.inject({
      method: "POST",
      url: "/v1/clinic/platform-source-adoptions",
      headers: {
        "x-tenant-id": "ten-adoption",
        "x-clinic-id": "cli-a",
        "idempotency-key": "nurse-adopt-001",
      },
      payload: {
        catalogKind: "PLATFORM_PHARMACOPOEIA",
        sourceId: "src-pharma-1",
        versionId: "ver-pharma-1",
        contentSha256: SHA,
        decision: "REJECT",
        expectedStatus: "PENDING",
        expectedRevision: 0,
        applicability: "nurse cannot",
      },
    });
    expect(nurseDenied.statusCode).toBe(403);

    const nurseVersions = await nurseApp.inject({
      method: "GET",
      url: "/v1/clinic/platform-source-adoptions/product-instruction-versions",
      headers: {
        "x-tenant-id": "ten-adoption",
        "x-clinic-id": "cli-a",
      },
    });
    expect(nurseVersions.statusCode).toBe(403);

    const adminApp = appWith(store, clinicAdmin("cli-a"));
    const adminDenied = await adminApp.inject({
      method: "POST",
      url: "/v1/clinic/platform-source-adoptions",
      headers: {
        "x-tenant-id": "ten-adoption",
        "x-clinic-id": "cli-a",
        "idempotency-key": "admin-adopt-001",
      },
      payload: {
        catalogKind: "PLATFORM_PHARMACOPOEIA",
        sourceId: "src-pharma-1",
        versionId: "ver-pharma-1",
        contentSha256: SHA,
        decision: "REJECT",
        expectedStatus: "PENDING",
        expectedRevision: 0,
        applicability: "admin cannot",
      },
    });
    expect(adminDenied.statusCode).toBe(403);
  });

  it("denies cross-tenant header spoof against principal membership", async () => {
    const store = new InMemoryClinicPlatformSourceAdoptionStore();
    store.seedPlatformSources([readySource()]);
    const app = appWith(store, doctor("cli-a"));
    const denied = await app.inject({
      method: "POST",
      url: "/v1/clinic/platform-source-adoptions",
      headers: {
        "x-tenant-id": "ten-other",
        "x-clinic-id": "cli-a",
        "idempotency-key": "cross-tenant-001",
      },
      payload: {
        catalogKind: "PLATFORM_PHARMACOPOEIA",
        sourceId: "src-pharma-1",
        versionId: "ver-pharma-1",
        contentSha256: SHA,
        decision: "ADOPT",
        expectedStatus: "PENDING",
        expectedRevision: 0,
        applicability: "spoofed tenant",
      },
    });
    expect(denied.statusCode).toBe(403);
  });

  it("denies cross-clinic and missing physician qualification; 409 on CAS; 503 unconfigured", async () => {
    const store = new InMemoryClinicPlatformSourceAdoptionStore();
    store.seedPlatformSources([readySource()]);
    const appA = appWith(store, doctor("cli-a"));
    await appA.inject({
      method: "POST",
      url: "/v1/clinic/platform-source-adoptions",
      headers: {
        "x-tenant-id": "ten-adoption",
        "x-clinic-id": "cli-a",
        "idempotency-key": "adopt-a-001",
      },
      payload: {
        catalogKind: "PLATFORM_PHARMACOPOEIA",
        sourceId: "src-pharma-1",
        versionId: "ver-pharma-1",
        contentSha256: SHA,
        decision: "ADOPT",
        expectedStatus: "PENDING",
        expectedRevision: 0,
        applicability: "clinic a",
      },
    });

    const appB = appWith(store, doctor("cli-b"));
    const listB = await appB.inject({
      method: "GET",
      url: "/v1/clinic/platform-source-adoptions",
      headers: {
        "x-tenant-id": "ten-adoption",
        "x-clinic-id": "cli-b",
      },
    });
    expect(listB.statusCode).toBe(200);
    expect(listB.json().data.adoptions).toHaveLength(0);

    const cas = await appA.inject({
      method: "POST",
      url: "/v1/clinic/platform-source-adoptions",
      headers: {
        "x-tenant-id": "ten-adoption",
        "x-clinic-id": "cli-a",
        "idempotency-key": "adopt-a-stale",
      },
      payload: {
        catalogKind: "PLATFORM_PHARMACOPOEIA",
        sourceId: "src-pharma-1",
        versionId: "ver-pharma-1",
        contentSha256: SHA,
        decision: "ADOPT",
        expectedStatus: "PENDING",
        expectedRevision: 0,
        applicability: "stale cas",
      },
    });
    expect(cas.statusCode).toBe(409);

    const noQual = appWith(
      store,
      doctor("cli-a", {
        clinicalQualifications: [],
      }),
    );
    const denied = await noQual.inject({
      method: "GET",
      url: "/v1/clinic/platform-source-adoptions",
      headers: {
        "x-tenant-id": "ten-adoption",
        "x-clinic-id": "cli-a",
      },
    });
    expect(denied.statusCode).toBe(403);
    // AuthorizationService denies DOCTOR without PHYSICIAN before route-layer
    // trustedPhysicianReference; store must not be consulted.
    expect(denied.json().error.code).toBe("PLATFORM_SOURCE_ADOPTION_FORBIDDEN");

    const bare = buildApp({
      principalResolver: doctor("cli-a"),
      now: () => NOW,
    });
    apps.push(bare);
    const unconfigured = await bare.inject({
      method: "GET",
      url: "/v1/clinic/platform-source-adoptions",
      headers: {
        "x-tenant-id": "ten-adoption",
        "x-clinic-id": "cli-a",
      },
    });
    expect(unconfigured.statusCode).toBe(503);
    expect(unconfigured.json().error.code).toBe(
      "PLATFORM_SOURCE_ADOPTION_STORE_UNCONFIGURED",
    );
  });

  it("product metadata read audits and fails closed when audit write throws", async () => {
    const store = new InMemoryClinicPlatformSourceAdoptionStore();
    store.seedProductInstructionVersions([readyProduct()]);
    const app = appWith(store, doctor("cli-a"));
    const ok = await app.inject({
      method: "GET",
      url: "/v1/clinic/platform-source-adoptions/product-instruction-versions",
      headers: {
        "x-tenant-id": "ten-adoption",
        "x-clinic-id": "cli-a",
      },
    });
    expect(ok.statusCode).toBe(200);
    expect(
      store.auditLog.some((item) => item.action === "READ_PRODUCT_VERSIONS"),
    ).toBe(true);

    store.setAuditFailure(true);
    await expect(
      store.listProductInstructionVersions({
        tenantId: "ten-adoption",
        clinicId: "cli-a",
        actorId: "doctor-cli-a",
        correlationId: "corr-audit-fail",
        now: NOW,
      }),
    ).rejects.toThrow(/AUDIT_WRITE_FAILED/);
  });

  it("exact replay returns immutable receipt and current decision separately", async () => {
    const store = new InMemoryClinicPlatformSourceAdoptionStore();
    store.seedPlatformSources([readySource()]);
    const app = appWith(store, doctor("cli-a"));
    const payload = {
      catalogKind: "PLATFORM_PHARMACOPOEIA",
      sourceId: "src-pharma-1",
      versionId: "ver-pharma-1",
      contentSha256: SHA,
      decision: "ADOPT",
      expectedStatus: "PENDING",
      expectedRevision: 0,
      applicability: "replay case",
    };
    const first = await app.inject({
      method: "POST",
      url: "/v1/clinic/platform-source-adoptions",
      headers: {
        "x-tenant-id": "ten-adoption",
        "x-clinic-id": "cli-a",
        "idempotency-key": "replay-001",
      },
      payload,
    });
    expect(first.statusCode).toBe(200);

    await app.inject({
      method: "POST",
      url: "/v1/clinic/platform-source-adoptions",
      headers: {
        "x-tenant-id": "ten-adoption",
        "x-clinic-id": "cli-a",
        "idempotency-key": "revoke-001",
      },
      payload: {
        ...payload,
        decision: "REVOKE",
        expectedStatus: "ADOPTED",
        expectedRevision: 1,
        applicability: "revoke after",
      },
    });

    const replay = await app.inject({
      method: "POST",
      url: "/v1/clinic/platform-source-adoptions",
      headers: {
        "x-tenant-id": "ten-adoption",
        "x-clinic-id": "cli-a",
        "idempotency-key": "replay-001",
      },
      payload,
    });
    expect(replay.statusCode).toBe(200);
    const data = replay.json().data;
    expect(data.replayed).toBe(true);
    expect(data.decisionReceipt.toStatus).toBe("ADOPTED");
    expect(data.currentDecision.status).toBe("REVOKED");
    expect(data.currentDecision.effectiveForClinic).toBe(false);
  });

  it("instruction-origin-mappings require mapping store; physician only; suggestions stay false", async () => {
    const RELEASE_ID = "11111111-1111-4111-8111-111111111111";
    const INSTRUCTION_ID = "22222222-2222-4222-8222-222222222222";
    const withoutMapping = appWith(
      new InMemoryClinicPlatformSourceAdoptionStore(),
      doctor("cli-a"),
    );
    const missing = await withoutMapping.inject({
      method: "GET",
      url: `/v1/clinic/platform-source-adoptions/instruction-origin-mappings?knowledgeReleaseId=${RELEASE_ID}&instructionId=${INSTRUCTION_ID}`,
      headers: {
        "x-tenant-id": "ten-adoption",
        "x-clinic-id": "cli-a",
      },
    });
    expect(missing.statusCode).toBe(503);
    expect(missing.json().error.code).toBe(
      "INSTRUCTION_ORIGIN_MAPPING_STORE_UNCONFIGURED",
    );

    const fakeMapping = {
      async getMapping() {
        return {
          ok: true as const,
          mapping: {
            knowledgeReleaseId: RELEASE_ID,
            instructionId: INSTRUCTION_ID,
            status: null,
            revision: 0,
            unbound: true,
            catalogKind: null,
            sourceId: null,
            versionId: null,
            contentSha256: null,
            practitionerReference: null,
            actorId: null,
            decidedAt: null,
            currentlyEffective: false,
            platformGate: null,
            clinicalSuggestionsEnabled: false as const,
            ownershipScope: "CLINIC" as const,
            isPatientRecord: false as const,
            notice:
              "说明书来源映射不是纳入、适用性确认、签署、开方或启用临床候选；clinicalSuggestionsEnabled 恒为 false。",
          },
        };
      },
      async decide(input: {
        decision: string;
        sourceId: string | null;
        contentSha256: string | null;
      }) {
        return {
          ok: true as const,
          replayed: false,
          decisionReceipt: {
            operationId: "op-map-route",
            decision: input.decision,
            fromStatus: null,
            toStatus: "BOUND",
            fromRevision: 0,
            toRevision: 1,
            knowledgeReleaseId: RELEASE_ID,
            instructionId: INSTRUCTION_ID,
            catalogKind: "PLATFORM_PRODUCT_INSTRUCTION" as const,
            sourceId: input.sourceId ?? "ref-product-1",
            versionId: "ver-product-1",
            contentSha256: input.contentSha256 ?? PRODUCT_SHA,
            practitionerReference: ROLE,
            actorId: "doctor-cli-a",
            decidedAt: NOW.toISOString(),
            correlationId: "corr-map",
          },
          currentMapping: {
            knowledgeReleaseId: RELEASE_ID,
            instructionId: INSTRUCTION_ID,
            status: "BOUND" as const,
            revision: 1,
            unbound: false,
            catalogKind: "PLATFORM_PRODUCT_INSTRUCTION" as const,
            sourceId: "ref-product-1",
            versionId: "ver-product-1",
            contentSha256: PRODUCT_SHA,
            practitionerReference: ROLE,
            actorId: "doctor-cli-a",
            decidedAt: NOW.toISOString(),
            currentlyEffective: true,
            platformGate: {
              currentlyEligible: true,
              ready: false,
              catalogState: "ready" as const,
              abstentionCode: null,
              abstentionMessage: null,
              reason: null,
            },
            clinicalSuggestionsEnabled: false as const,
            ownershipScope: "CLINIC" as const,
            isPatientRecord: false as const,
            notice:
              "说明书来源映射不是纳入、适用性确认、签署、开方或启用临床候选；clinicalSuggestionsEnabled 恒为 false。",
          },
        };
      },
    };
    const store = new InMemoryClinicPlatformSourceAdoptionStore();
    (
      store as InMemoryClinicPlatformSourceAdoptionStore & {
        instructionOriginMappings: typeof fakeMapping;
      }
    ).instructionOriginMappings = fakeMapping;
    const app = appWith(store, doctor("cli-a"));
    const listed = await app.inject({
      method: "GET",
      url: `/v1/clinic/platform-source-adoptions/instruction-origin-mappings?knowledgeReleaseId=${RELEASE_ID}&instructionId=${INSTRUCTION_ID}`,
      headers: {
        "x-tenant-id": "ten-adoption",
        "x-clinic-id": "cli-a",
      },
    });
    expect(listed.statusCode).toBe(200);
    expect(listed.json().data.clinicalSuggestionsEnabled).toBe(false);
    expect(listed.json().data.mapping.unbound).toBe(true);

    const confirmed = await app.inject({
      method: "POST",
      url: "/v1/clinic/platform-source-adoptions/instruction-origin-mappings",
      headers: {
        "x-tenant-id": "ten-adoption",
        "x-clinic-id": "cli-a",
        "idempotency-key": "map-confirm-001",
      },
      payload: {
        knowledgeReleaseId: RELEASE_ID,
        instructionId: INSTRUCTION_ID,
        decision: "CONFIRM",
        expectedRevision: 0,
        sourceId: "ref-product-1",
        versionId: "ver-product-1",
        contentSha256: PRODUCT_SHA,
      },
    });
    expect(confirmed.statusCode).toBe(200);
    expect(confirmed.json().data.clinicalSuggestionsEnabled).toBe(false);
    expect(confirmed.json().data.notice).toMatch(/不是纳入/);

    const nurseDenied = await appWith(store, nurse("cli-a")).inject({
      method: "POST",
      url: "/v1/clinic/platform-source-adoptions/instruction-origin-mappings",
      headers: {
        "x-tenant-id": "ten-adoption",
        "x-clinic-id": "cli-a",
        "idempotency-key": "map-nurse-001",
      },
      payload: {
        knowledgeReleaseId: RELEASE_ID,
        instructionId: INSTRUCTION_ID,
        decision: "CONFIRM",
        expectedRevision: 0,
        sourceId: "ref-product-1",
        versionId: "ver-product-1",
        contentSha256: PRODUCT_SHA,
      },
    });
    expect(nurseDenied.statusCode).toBe(403);
  });

  it("instruction-clinical-scopes require scope store; physician only; suggestions stay false", async () => {
    const RELEASE_ID = "11111111-1111-4111-8111-111111111111";
    const INSTRUCTION_ID = "22222222-2222-4222-8222-222222222222";
    const STRUCT_SHA = "b".repeat(64);
    const withoutScope = appWith(
      new InMemoryClinicPlatformSourceAdoptionStore(),
      doctor("cli-a"),
    );
    const missing = await withoutScope.inject({
      method: "GET",
      url: `/v1/clinic/platform-source-adoptions/instruction-clinical-scopes?knowledgeReleaseId=${RELEASE_ID}&instructionId=${INSTRUCTION_ID}`,
      headers: {
        "x-tenant-id": "ten-adoption",
        "x-clinic-id": "cli-a",
      },
    });
    expect(missing.statusCode).toBe(503);
    expect(missing.json().error.code).toBe("CLINICAL_SCOPE_STORE_UNCONFIGURED");

    const fakeClinicalScopes = {
      async getScope() {
        return {
          ok: true as const,
          scope: {
            knowledgeReleaseId: RELEASE_ID,
            instructionId: INSTRUCTION_ID,
            status: null,
            revision: 0,
            unbound: true,
            catalogKind: null,
            sourceId: null,
            versionId: null,
            contentSha256: null,
            mappingRevision: null,
            instructionStructuredContentSha256: null,
            reviewedBy: null,
            reviewedAt: null,
            indicationIcd10Codes: [] as const,
            scopePayloadSha256: null,
            practitionerReference: null,
            actorId: null,
            decidedAt: null,
            effectiveForClinic: false,
            clinicalSuggestionsEnabled: false as const,
            ownershipScope: "CLINIC" as const,
            isPatientRecord: false as const,
            notice:
              "说明书临床适用范围不是纳入、来源映射、签署、开方或启用临床候选；clinicalSuggestionsEnabled 恒为 false。",
          },
          authoritySnapshot: null,
        };
      },
      async decide(input: {
        decision: string;
        indicationIcd10Codes: readonly string[] | null;
      }) {
        return {
          ok: true as const,
          replayed: false,
          decisionReceipt: {
            operationId: "op-scope-route",
            decision: input.decision,
            fromStatus: null,
            toStatus: "CONFIRMED" as const,
            fromRevision: 0,
            toRevision: 1,
            knowledgeReleaseId: RELEASE_ID,
            instructionId: INSTRUCTION_ID,
            catalogKind: "PLATFORM_PRODUCT_INSTRUCTION" as const,
            sourceId: "ref-product-1",
            versionId: "ver-product-1",
            contentSha256: PRODUCT_SHA,
            mappingRevision: 1,
            instructionStructuredContentSha256: STRUCT_SHA,
            reviewedBy: "independent-reviewer",
            reviewedAt: "2026-09-01T00:00:00.000Z",
            indicationIcd10Codes: input.indicationIcd10Codes ?? ["J06.9"],
            scopePayloadSha256: "c".repeat(64),
            practitionerReference: ROLE,
            actorId: "doctor-cli-a",
            decidedAt: NOW.toISOString(),
            correlationId: "corr-scope",
          },
          currentScope: {
            knowledgeReleaseId: RELEASE_ID,
            instructionId: INSTRUCTION_ID,
            status: "CONFIRMED" as const,
            revision: 1,
            unbound: false,
            catalogKind: "PLATFORM_PRODUCT_INSTRUCTION" as const,
            sourceId: "ref-product-1",
            versionId: "ver-product-1",
            contentSha256: PRODUCT_SHA,
            mappingRevision: 1,
            instructionStructuredContentSha256: STRUCT_SHA,
            reviewedBy: "independent-reviewer",
            reviewedAt: "2026-09-01T00:00:00.000Z",
            indicationIcd10Codes: input.indicationIcd10Codes ?? ["J06.9"],
            scopePayloadSha256: "c".repeat(64),
            practitionerReference: ROLE,
            actorId: "doctor-cli-a",
            decidedAt: NOW.toISOString(),
            effectiveForClinic: true,
            clinicalSuggestionsEnabled: false as const,
            ownershipScope: "CLINIC" as const,
            isPatientRecord: false as const,
            notice:
              "说明书临床适用范围不是纳入、来源映射、签署、开方或启用临床候选；clinicalSuggestionsEnabled 恒为 false。",
          },
        };
      },
    };
    const store = new InMemoryClinicPlatformSourceAdoptionStore();
    (
      store as InMemoryClinicPlatformSourceAdoptionStore & {
        clinicalScopes: typeof fakeClinicalScopes;
      }
    ).clinicalScopes = fakeClinicalScopes;
    const app = appWith(store, doctor("cli-a"));
    const listed = await app.inject({
      method: "GET",
      url: `/v1/clinic/platform-source-adoptions/instruction-clinical-scopes?knowledgeReleaseId=${RELEASE_ID}&instructionId=${INSTRUCTION_ID}`,
      headers: {
        "x-tenant-id": "ten-adoption",
        "x-clinic-id": "cli-a",
      },
    });
    expect(listed.statusCode).toBe(200);
    expect(listed.json().data.clinicalSuggestionsEnabled).toBe(false);
    expect(listed.json().data.scope.unbound).toBe(true);

    const confirmed = await app.inject({
      method: "POST",
      url: "/v1/clinic/platform-source-adoptions/instruction-clinical-scopes",
      headers: {
        "x-tenant-id": "ten-adoption",
        "x-clinic-id": "cli-a",
        "idempotency-key": "scope-confirm-001",
      },
      payload: {
        knowledgeReleaseId: RELEASE_ID,
        instructionId: INSTRUCTION_ID,
        decision: "CONFIRM",
        expectedRevision: 0,
        expectedMappingRevision: 1,
        expectedInstructionStructuredContentSha256: STRUCT_SHA,
        expectedReviewedBy: "independent-reviewer",
        expectedReviewedAt: "2026-09-01T00:00:00.000Z",
        indicationIcd10Codes: ["J06.9"],
      },
    });
    expect(confirmed.statusCode).toBe(200);
    expect(confirmed.json().data.clinicalSuggestionsEnabled).toBe(false);
    expect(confirmed.json().data.notice).toMatch(/不是签署/);

    const nurseDenied = await appWith(store, nurse("cli-a")).inject({
      method: "POST",
      url: "/v1/clinic/platform-source-adoptions/instruction-clinical-scopes",
      headers: {
        "x-tenant-id": "ten-adoption",
        "x-clinic-id": "cli-a",
        "idempotency-key": "scope-nurse-001",
      },
      payload: {
        knowledgeReleaseId: RELEASE_ID,
        instructionId: INSTRUCTION_ID,
        decision: "CONFIRM",
        expectedRevision: 0,
        expectedMappingRevision: 1,
        expectedInstructionStructuredContentSha256: STRUCT_SHA,
        expectedReviewedBy: "independent-reviewer",
        expectedReviewedAt: "2026-09-01T00:00:00.000Z",
        indicationIcd10Codes: ["J06.9"],
      },
    });
    expect(nurseDenied.statusCode).toBe(403);
  });
});
