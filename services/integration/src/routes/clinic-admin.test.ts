import { afterEach, describe, expect, it, vi } from "vitest";
import { InMemoryProviderSecretCustody } from "../adapters/construction/in-memory-provider-secret-custody.js";
import { InMemoryScribeConsentMaterialStore } from "../adapters/construction/in-memory-scribe-consent-material-store.js";
import { buildApp } from "../app.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import type { ClinicProfileReadPort } from "../ports/clinic-profile-read-port.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";
import type { StaffRosterViewReader } from "../ports/staff-roster-view-reader.js";
import type { WorkspaceCapabilityScopeReader } from "../ports/workspace-capability-scope-reader.js";

const apps: ReturnType<typeof buildApp>[] = [];
const headers = {
  "x-tenant-id": "tenant-a",
  "x-clinic-id": "clinic-a",
  "x-correlation-id": "clinic-admin-1",
};

function clinicAdminPrincipal(
  overrides: Partial<AuthenticatedPrincipal> = {},
): AuthenticatedPrincipal {
  const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };
  return {
    id: "clinic-admin-1",
    roleAssignments: [{ role: "CLINIC_ADMIN", ...scope, active: true }],
    clinicMemberships: [{ ...scope, active: true }],
    clinicalQualifications: [],
    ...overrides,
  };
}

function readers(): {
  clinicProfileReadPort: ClinicProfileReadPort & {
    read: ReturnType<typeof vi.fn>;
  };
  staffRosterViewReader: StaffRosterViewReader & {
    read: ReturnType<typeof vi.fn>;
  };
  workspaceCapabilityScopeReader: WorkspaceCapabilityScopeReader & {
    read: ReturnType<typeof vi.fn>;
  };
} {
  return {
    clinicProfileReadPort: {
      read: vi.fn().mockResolvedValue({
        state: "configured",
        profile: {
          displayName: "春和诊所",
          timezone: "Asia/Shanghai",
          phone: "010-12345678",
        },
      }),
    },
    staffRosterViewReader: {
      read: vi.fn().mockResolvedValue({
        state: "available",
        staff: [
          {
            membershipId: "membership-doctor-1",
            displayName: "张医生",
            roles: ["DOCTOR"],
            qualificationSummary: "physician-confirmed",
            status: "active",
          },
        ],
        asOf: "2026-08-24T00:00:00.000Z",
      }),
    },
    workspaceCapabilityScopeReader: {
      read: vi.fn().mockResolvedValue({
        state: "implicit-default",
        scope: {
          drugCatalogVisible: false,
          inventoryStatusVisible: false,
          billingShellVisible: false,
        },
      }),
    },
  };
}

const clinicAdmin: PrincipalResolver = {
  resolve: vi.fn().mockResolvedValue(clinicAdminPrincipal()),
};

afterEach(async () => {
  await Promise.all(apps.splice(0).map(async (app) => app.close()));
});

describe("Clinic Admin read-only API", () => {
  it.each([
    {
      url: "/v1/clinic-admin/profile",
      code: "CLINIC_PROFILE_READER_UNCONFIGURED",
      message: "诊所资料读取来源尚未配置。",
    },
    {
      url: "/v1/clinic-admin/staff",
      code: "STAFF_ROSTER_READER_UNCONFIGURED",
      message: "工作人员名单读取来源尚未配置。",
    },
    {
      url: "/v1/clinic-admin/capability-scope",
      code: "WORKSPACE_CAPABILITY_SCOPE_READER_UNCONFIGURED",
      message: "工作台能力范围读取来源尚未配置。",
    },
  ])(
    "returns a stable unconfigured source error for $url",
    async ({ url, code, message }) => {
      const app = buildApp({ principalResolver: clinicAdmin });
      apps.push(app);

      const response = await app.inject({ method: "GET", url, headers });

      expect(response.statusCode).toBe(503);
      expect(response.headers["x-correlation-id"]).toBe("clinic-admin-1");
      expect(response.json()).toEqual({
        error: {
          code,
          message,
          correlationId: "clinic-admin-1",
          retryable: false,
        },
      });
    },
  );

  it("returns the three scoped read models with the request correlation ID", async () => {
    const readOnlyReaders = readers();
    const app = buildApp({
      principalResolver: clinicAdmin,
      ...readOnlyReaders,
    });
    apps.push(app);

    const [profile, staff, capabilityScope] = await Promise.all([
      app.inject({
        method: "GET",
        url: "/v1/clinic-admin/profile",
        headers,
      }),
      app.inject({ method: "GET", url: "/v1/clinic-admin/staff", headers }),
      app.inject({
        method: "GET",
        url: "/v1/clinic-admin/capability-scope",
        headers,
      }),
    ]);

    expect(profile.statusCode).toBe(200);
    expect(profile.json()).toMatchObject({
      data: {
        profile: {
          state: "configured",
          profile: { displayName: "春和诊所" },
        },
      },
      correlationId: "clinic-admin-1",
    });
    expect(staff.statusCode).toBe(200);
    expect(staff.json()).toMatchObject({
      data: {
        staff: { state: "available", staff: [{ displayName: "张医生" }] },
      },
      correlationId: "clinic-admin-1",
    });
    expect(capabilityScope.statusCode).toBe(200);
    expect(capabilityScope.json()).toMatchObject({
      data: {
        capabilityScope: {
          state: "implicit-default",
          scope: { drugCatalogVisible: false },
        },
      },
      correlationId: "clinic-admin-1",
    });
    expect(readOnlyReaders.clinicProfileReadPort.read).toHaveBeenCalledWith({
      tenantId: "tenant-a",
      clinicId: "clinic-a",
    });
    expect(readOnlyReaders.staffRosterViewReader.read).toHaveBeenCalledWith({
      tenantId: "tenant-a",
      clinicId: "clinic-a",
    });
    expect(
      readOnlyReaders.workspaceCapabilityScopeReader.read,
    ).toHaveBeenCalledWith({ tenantId: "tenant-a", clinicId: "clinic-a" });
  });

  it("denies an untrusted clinic scope before calling any reader", async () => {
    const readOnlyReaders = readers();
    const app = buildApp({
      principalResolver: {
        resolve: vi.fn().mockResolvedValue(
          clinicAdminPrincipal({
            roleAssignments: [
              {
                role: "CLINIC_ADMIN",
                tenantId: "tenant-b",
                clinicId: "clinic-a",
                active: true,
              },
            ],
            clinicMemberships: [
              { tenantId: "tenant-b", clinicId: "clinic-a", active: true },
            ],
          }),
        ),
      },
      ...readOnlyReaders,
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/clinic-admin/staff",
      headers,
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({
      error: {
        code: "CLINIC_ADMIN_ACCESS_FORBIDDEN",
        correlationId: "clinic-admin-1",
      },
    });
    expect(readOnlyReaders.clinicProfileReadPort.read).not.toHaveBeenCalled();
    expect(readOnlyReaders.staffRosterViewReader.read).not.toHaveBeenCalled();
    expect(
      readOnlyReaders.workspaceCapabilityScopeReader.read,
    ).not.toHaveBeenCalled();
  });

  it("denies a doctor without the Clinic Admin role before reader access", async () => {
    const readOnlyReaders = readers();
    const app = buildApp({
      principalResolver: {
        resolve: vi.fn().mockResolvedValue({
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
          clinicalQualifications: [],
        }),
      },
      ...readOnlyReaders,
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/clinic-admin/profile",
      headers,
    });

    expect(response.statusCode).toBe(403);
    expect(readOnlyReaders.clinicProfileReadPort.read).not.toHaveBeenCalled();
  });
});

const wrappingKeyHex = "a".repeat(64);
const headersScope = { tenantId: "tenant-a", clinicId: "clinic-a" };
const syntheticConsentText =
  "SYNTHETIC_TEST_ONLY：本文本仅用于诊所管理路由契约测试，不是患者告知全文，不得用于真实问诊录音。";

function nursePrincipal(): PrincipalResolver {
  return {
    resolve: vi.fn().mockResolvedValue({
      id: "nurse-1",
      roleAssignments: [
        {
          role: "NURSE",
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
  };
}

function physicianPrincipal(): PrincipalResolver {
  return {
    resolve: vi.fn().mockResolvedValue({
      id: "doctor-1",
      roleAssignments: [
        {
          role: "DOCTOR",
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          active: true,
        },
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
      clinicalQualifications: [
        {
          type: "PHYSICIAN",
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          active: true,
        },
      ],
    }),
  };
}

describe("Clinic Admin scribe runtime custody", () => {
  it("denies a nurse from configuring provider secrets", async () => {
    const app = buildApp({
      principalResolver: nursePrincipal(),
      providerSecretCustody: new InMemoryProviderSecretCustody(),
      providerSecretWrappingKeyHex: wrappingKeyHex,
    });
    apps.push(app);
    const response = await app.inject({
      method: "POST",
      url: "/v1/clinic-admin/provider-secrets",
      headers,
      payload: {
        kind: "ASR_TRANSCRIPTION",
        secret: "synthetic-asr-key-never-echo",
        processingRegion: "CN",
      },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe(
      "PROVIDER_SECRET_CLINIC_WRITE_FORBIDDEN",
    );
    expect(JSON.stringify(response.json())).not.toContain(
      "synthetic-asr-key-never-echo",
    );
  });

  it("fails closed on the retired clinic-admin secret write path", async () => {
    const custody = new InMemoryProviderSecretCustody();
    const store = new InMemoryScribeConsentMaterialStore();
    const app = buildApp({
      principalResolver: clinicAdmin,
      providerSecretCustody: custody,
      scribeConsentMaterialStore: store,
      providerSecretWrappingKeyHex: wrappingKeyHex,
    });
    apps.push(app);
    const configured = await app.inject({
      method: "POST",
      url: "/v1/clinic-admin/provider-secrets",
      headers,
      payload: {
        kind: "ASR_TRANSCRIPTION",
        secret: "synthetic-asr-key-never-echo",
        processingRegion: "CN",
        endpoint: "https://asr.tencentcloudapi.com.cn",
      },
    });
    expect(configured.statusCode).toBe(403);
    expect(configured.json().error.code).toBe(
      "PROVIDER_SECRET_CLINIC_WRITE_FORBIDDEN",
    );
    expect(JSON.stringify(configured.json())).not.toContain(
      "synthetic-asr-key-never-echo",
    );
    expect(
      await custody.hasConfiguredSecret(headersScope, "ASR_TRANSCRIPTION"),
    ).toBe(false);

    const status = await app.inject({
      method: "GET",
      url: "/v1/clinic-admin/scribe-runtime",
      headers,
    });
    expect(status.statusCode).toBe(200);
    expect(status.json().data).toMatchObject({
      asrConfigured: false,
      llmConfigured: false,
      asr: { state: "UNAVAILABLE", vendorDisplayName: null },
      llm: { state: "UNAVAILABLE", vendorDisplayName: null },
      consentApproved: false,
      processingRegion: "CN",
      runtimeLocked: true,
    });
  });

  it("does not process wrapping keys or overseas hosts on the retired write path", async () => {
    const custody = new InMemoryProviderSecretCustody();
    const withoutKey = buildApp({
      principalResolver: clinicAdmin,
      providerSecretCustody: custody,
    });
    apps.push(withoutKey);
    const missingKey = await withoutKey.inject({
      method: "POST",
      url: "/v1/clinic-admin/provider-secrets",
      headers,
      payload: {
        kind: "ASR_TRANSCRIPTION",
        secret: "synthetic-asr-key-never-echo",
        processingRegion: "CN",
      },
    });
    expect(missingKey.statusCode).toBe(403);
    expect(missingKey.json().error.code).toBe(
      "PROVIDER_SECRET_CLINIC_WRITE_FORBIDDEN",
    );

    const withKey = buildApp({
      principalResolver: clinicAdmin,
      providerSecretCustody: custody,
      providerSecretWrappingKeyHex: wrappingKeyHex,
    });
    apps.push(withKey);
    const overseas = await withKey.inject({
      method: "POST",
      url: "/v1/clinic-admin/provider-secrets",
      headers,
      payload: {
        kind: "ASR_TRANSCRIPTION",
        secret: "synthetic-asr-key-never-echo",
        processingRegion: "CN",
        endpoint: "https://api.openai.com/v1/audio",
      },
    });
    expect(overseas.statusCode).toBe(403);
    expect(overseas.json().error.code).toBe(
      "PROVIDER_SECRET_CLINIC_WRITE_FORBIDDEN",
    );
    expect(JSON.stringify(overseas.json())).not.toContain(
      "synthetic-asr-key-never-echo",
    );
  });

  it("lets a physician register synthetic consent material and keeps clinic-admin-only actors out", async () => {
    const store = new InMemoryScribeConsentMaterialStore();
    const custody = new InMemoryProviderSecretCustody();
    custody.seedConfigured({ tenantId: "tenant-a", clinicId: "clinic-a" });
    const adminApp = buildApp({
      principalResolver: clinicAdmin,
      providerSecretCustody: custody,
      scribeConsentMaterialStore: store,
    });
    apps.push(adminApp);
    const denied = await adminApp.inject({
      method: "POST",
      url: "/v1/clinic-admin/scribe-consent-material",
      headers,
      payload: {
        version: "synthetic-route-v1",
        displayText: syntheticConsentText,
        clinicDoctorConfirmed: true,
      },
    });
    expect(denied.statusCode).toBe(403);

    const physicianApp = buildApp({
      principalResolver: physicianPrincipal(),
      providerSecretCustody: custody,
      scribeConsentMaterialStore: store,
    });
    apps.push(physicianApp);
    const registered = await physicianApp.inject({
      method: "POST",
      url: "/v1/clinic-admin/scribe-consent-material",
      headers,
      payload: {
        version: "synthetic-route-v1",
        displayText: syntheticConsentText,
        clinicDoctorConfirmed: true,
      },
    });
    expect(registered.statusCode).toBe(200);
    expect(registered.json().data).toMatchObject({
      version: "synthetic-route-v1",
      syntheticTestOnly: false,
    });
    expect(registered.json().data.contentSha256).toMatch(/^[a-f0-9]{64}$/u);

    const status = await physicianApp.inject({
      method: "GET",
      url: "/v1/clinic-admin/scribe-runtime",
      headers,
    });
    expect(status.json().data).toMatchObject({
      asrConfigured: true,
      consentApproved: true,
      runtimeLocked: false,
    });
  });

  it("requires admin authority and explicit confirmation before registering a supplier", async () => {
    const registerSupplier = vi
      .fn()
      .mockResolvedValue({ code: "supplier-1", name: "合成医药公司" });
    const store = {
      registerSupplier,
      createDraft: vi.fn(),
      getDraft: vi.fn(),
      listDrafts: vi.fn(),
      postDraft: vi.fn(),
    };
    const app = buildApp({
      principalResolver: {
        resolve: async () =>
          clinicAdminPrincipal({
            roleAssignments: [
              {
                role: "NURSE",
                tenantId: "tenant-a",
                clinicId: "another-clinic",
                active: true,
              },
              {
                role: "CLINIC_ADMIN",
                tenantId: "tenant-a",
                clinicId: "clinic-a",
                active: true,
              },
            ],
          }),
      },
      drugIntakeDraftStore: store,
    });
    apps.push(app);
    const url = "/v1/clinic-admin/inventory/suppliers";
    expect(
      (
        await app.inject({
          method: "POST",
          url,
          headers,
          payload: { name: "合成医药公司", humanConfirmed: false },
        })
      ).statusCode,
    ).toBe(400);
    expect(registerSupplier).not.toHaveBeenCalled();
    expect(
      (
        await app.inject({
          method: "POST",
          url,
          headers,
          payload: { name: "合成医药公司", humanConfirmed: true },
        })
      ).statusCode,
    ).toBe(200);
    expect(registerSupplier).toHaveBeenCalledWith(
      { tenantId: "tenant-a", clinicId: "clinic-a" },
      "合成医药公司",
      expect.objectContaining({ id: "clinic-admin-1", role: "CLINIC_ADMIN" }),
      expect.any(String),
    );
    const nurse = buildApp({
      principalResolver: {
        resolve: async () =>
          clinicAdminPrincipal({
            roleAssignments: [
              {
                role: "NURSE",
                tenantId: "tenant-a",
                clinicId: "clinic-a",
                active: true,
              },
            ],
          }),
      },
      drugIntakeDraftStore: store,
    });
    apps.push(nurse);
    registerSupplier.mockClear();
    expect(
      (
        await nurse.inject({
          method: "POST",
          url,
          headers,
          payload: { name: "合成医药公司", humanConfirmed: true },
        })
      ).statusCode,
    ).toBe(403);
    expect(registerSupplier).not.toHaveBeenCalled();
  });

  it("allows scoped history paging and rejects unbounded or invalid pages", async () => {
    const listDrafts = vi.fn().mockResolvedValue([]);
    const app = buildApp({
      principalResolver: clinicAdmin,
      drugIntakeDraftStore: {
        listDrafts,
        createDraft: vi.fn(),
        getDraft: vi.fn(),
        postDraft: vi.fn(),
      },
    });
    apps.push(app);
    const url = "/v1/clinic-admin/inventory/intake-drafts";
    expect(
      (
        await app.inject({
          method: "GET",
          url: `${url}?limit=21&offset=20`,
          headers,
        })
      ).statusCode,
    ).toBe(200);
    expect(listDrafts).toHaveBeenCalledWith(
      { tenantId: "tenant-a", clinicId: "clinic-a" },
      21,
      20,
    );
    for (const query of ["limit=101", "offset=-1", "offset=1.5"]) {
      expect(
        (await app.inject({ method: "GET", url: `${url}?${query}`, headers }))
          .statusCode,
      ).toBe(400);
    }
    expect(listDrafts).toHaveBeenCalledTimes(1);
  });

  it("parses intake draft with matrix payload and returns layout detection results", async () => {
    const reader = {
      search: vi.fn().mockResolvedValue([
        {
          id: "drug-jcdd-1",
          name: "曲咪新乳膏",
          erpItemCode: "ERP-QMX-001",
          baseStockUnit: "支",
        },
      ]),
    };
    const app = buildApp({
      principalResolver: clinicAdmin,
      drugCatalogReader: reader,
    });
    apps.push(app);

    const mockMatrix = [
      ["某某医药 销售结算单 （大标题）"],
      [
        "订单提交日期",
        "商品名称",
        "商品规格",
        "单位",
        "批号",
        "效期",
        "数量",
        "价格",
        "金额",
      ],
      [
        "2026/09/29",
        "曲咪新乳膏",
        "15g/支",
        "支",
        "240801",
        "2026/08/09",
        "10",
        "6.50",
        "65.00",
      ],
      ["合计：65.00元"],
    ];

    const response = await app.inject({
      method: "POST",
      url: "/v1/clinic-admin/inventory/intake-parse-draft",
      headers,
      payload: {
        type: "SPREADSHEET",
        matrix: mockMatrix,
      },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.data.lines).toHaveLength(1);
    expect(body.data.lines[0]).toMatchObject({
      drugName: "曲咪新乳膏",
      batchId: "240801",
      expiryDate: "2026-08-09",
      quantity: "10",
      uom: "支",
      unitPrice: "6.50",
    });
    expect(body.data.layout).toBeDefined();
    expect(body.data.layout.headerRowIndex).toBe(1);
    expect(body.data.layout.fieldIndices.drugName).toBe(1);
  });
});
