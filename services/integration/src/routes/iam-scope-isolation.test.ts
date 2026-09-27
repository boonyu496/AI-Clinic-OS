import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../app.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import {
  syntheticVerifiedIdentity,
  SyntheticVerifiedIdentityResolver,
} from "../testing/synthetic-identity-fixtures.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { PrescriptionDraftRepository } from "../ports/prescription-draft-repository.js";
import type { DispenseVerificationRepository } from "../ports/dispense-verification-repository.js";
import type { ErpNextInventoryReader } from "../ports/erpnext-inventory-reader.js";
import type { ClinicalDrugErpMappingRepository } from "../ports/clinical-drug-erp-mapping-repository.js";
import type {
  StaffIdentityLifecycleRepository,
  StaffInvitationRecord,
  StaffSessionRecord,
} from "../ports/staff-identity-lifecycle-repository.js";
import { hashToken } from "../domain/staff-identity-lifecycle.js";

const apps: ReturnType<typeof buildApp>[] = [];
const headers = {
  "x-tenant-id": "tenant-a",
  "x-clinic-id": "clinic-a",
  "x-correlation-id": "iam-scope-test-1",
};

function principal(
  role: "DOCTOR" | "NURSE" | "CLINIC_ADMIN" | "PLATFORM_ADMIN",
  overrides: Partial<AuthenticatedPrincipal> = {},
): AuthenticatedPrincipal {
  const scope =
    role === "PLATFORM_ADMIN"
      ? { tenantId: "GLOBAL", clinicId: "GLOBAL" }
      : { tenantId: "tenant-a", clinicId: "clinic-a" };

  return {
    id: `${role.toLowerCase()}-user-1`,
    authenticationIssuer: "https://idp.example.test",
    authenticationSessionId: `oidc-session:${role.toLowerCase()}-1`,
    authenticationExpiresAt: new Date("2026-12-31T23:59:59Z"),
    roleAssignments: [{ role, ...scope, active: true }],
    clinicMemberships: [{ ...scope, active: true }],
    clinicalQualifications:
      role === "DOCTOR" ? [{ type: "PHYSICIAN", ...scope, active: true }] : [],
    ...overrides,
  };
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map(async (app) => app.close()));
});

describe("G1-01-B / IAM-SCOPE-01: 四类内部工作台与作用域隔离 HTTP 契约测试", () => {
  describe("四类内部工作台服务端鉴权隔离", () => {
    it("PLATFORM_ADMIN 仅能访问 /v1/workspaces/platform-admin，访问临床工作台均被 403 阻断", async () => {
      const app = buildApp({
        principalResolver: {
          resolve: vi.fn().mockResolvedValue(principal("PLATFORM_ADMIN")),
        },
      });
      apps.push(app);

      // 访问自身工作台
      const platformRes = await app.inject({
        method: "GET",
        url: "/v1/workspaces/platform-admin",
        headers: {
          "x-tenant-id": "GLOBAL",
          "x-clinic-id": "GLOBAL",
          "x-correlation-id": "plat-test-1",
        },
      });
      expect(platformRes.statusCode).toBe(200);
      expect(platformRes.json().data.shell.workspaceId).toBe("platform-admin");

      // 越权访问医生工作台
      const docRes = await app.inject({
        method: "GET",
        url: "/v1/workspaces/doctor",
        headers,
      });
      expect(docRes.statusCode).toBe(403);
      expect(docRes.json().error.code).toBe("WORKSPACE_ACCESS_FORBIDDEN");

      // 越权访问护士工作台
      const nurseRes = await app.inject({
        method: "GET",
        url: "/v1/workspaces/nurse",
        headers,
      });
      expect(nurseRes.statusCode).toBe(403);
      expect(nurseRes.json().error.code).toBe("WORKSPACE_ACCESS_FORBIDDEN");

      // 越权访问诊所管理员工作台
      const adminRes = await app.inject({
        method: "GET",
        url: "/v1/workspaces/clinic-admin",
        headers,
      });
      expect(adminRes.statusCode).toBe(403);
      expect(adminRes.json().error.code).toBe("WORKSPACE_ACCESS_FORBIDDEN");
    });

    it("CLINIC_ADMIN 仅能访问 /v1/workspaces/clinic-admin，访问其他工作台均被 403 阻断", async () => {
      const app = buildApp({
        principalResolver: {
          resolve: vi.fn().mockResolvedValue(principal("CLINIC_ADMIN")),
        },
      });
      apps.push(app);

      const okRes = await app.inject({
        method: "GET",
        url: "/v1/workspaces/clinic-admin",
        headers,
      });
      expect(okRes.statusCode).toBe(200);
      expect(okRes.json().data.shell.workspaceId).toBe("clinic-admin");

      const failDoc = await app.inject({
        method: "GET",
        url: "/v1/workspaces/doctor",
        headers,
      });
      expect(failDoc.statusCode).toBe(403);

      const failPlatform = await app.inject({
        method: "GET",
        url: "/v1/workspaces/platform-admin",
        headers,
      });
      expect(failPlatform.statusCode).toBe(403);
    });

    it("DOCTOR 具备 PHYSICIAN 资格可进入 /v1/workspaces/doctor，缺少资格被 403 阻断", async () => {
      const qualifiedApp = buildApp({
        principalResolver: {
          resolve: vi.fn().mockResolvedValue(principal("DOCTOR")),
        },
      });
      apps.push(qualifiedApp);

      const okRes = await qualifiedApp.inject({
        method: "GET",
        url: "/v1/workspaces/doctor",
        headers,
      });
      expect(okRes.statusCode).toBe(200);
      expect(okRes.json().data.shell.workspaceId).toBe("doctor");

      // 无资格医生
      const unqualifiedApp = buildApp({
        principalResolver: {
          resolve: vi
            .fn()
            .mockResolvedValue(
              principal("DOCTOR", { clinicalQualifications: [] }),
            ),
        },
      });
      apps.push(unqualifiedApp);

      const failRes = await unqualifiedApp.inject({
        method: "GET",
        url: "/v1/workspaces/doctor",
        headers,
      });
      expect(failRes.statusCode).toBe(403);
      expect(failRes.json().error.code).toBe("WORKSPACE_ACCESS_FORBIDDEN");
    });

    it("NURSE 仅能进入 /v1/workspaces/nurse，访问医生或平台管理员工作台被 403 阻断", async () => {
      const app = buildApp({
        principalResolver: {
          resolve: vi.fn().mockResolvedValue(principal("NURSE")),
        },
      });
      apps.push(app);

      const okRes = await app.inject({
        method: "GET",
        url: "/v1/workspaces/nurse",
        headers,
      });
      expect(okRes.statusCode).toBe(200);
      expect(okRes.json().data.shell.workspaceId).toBe("nurse");

      const failDoc = await app.inject({
        method: "GET",
        url: "/v1/workspaces/doctor",
        headers,
      });
      expect(failDoc.statusCode).toBe(403);

      const failPlat = await app.inject({
        method: "GET",
        url: "/v1/workspaces/platform-admin",
        headers,
      });
      expect(failPlat.statusCode).toBe(403);
    });

    it("客户端伪造 x-role header 企图越权被服务端直接忽略并根据主体认证角色拦截", async () => {
      const app = buildApp({
        principalResolver: {
          resolve: vi.fn().mockResolvedValue(principal("NURSE")),
        },
      });
      apps.push(app);

      const res = await app.inject({
        method: "GET",
        url: "/v1/workspaces/doctor",
        headers: {
          ...headers,
          "x-role": "DOCTOR",
        },
      });
      expect(res.statusCode).toBe(403);
      expect(res.json().error.code).toBe("WORKSPACE_ACCESS_FORBIDDEN");
    });

    it("跨租户访问请求在工作台路由被 403 严格拒绝", async () => {
      const app = buildApp({
        principalResolver: {
          resolve: vi.fn().mockResolvedValue(
            principal("DOCTOR", {
              roleAssignments: [
                {
                  role: "DOCTOR",
                  tenantId: "tenant-other",
                  clinicId: "clinic-a",
                  active: true,
                },
              ],
              clinicMemberships: [
                {
                  tenantId: "tenant-other",
                  clinicId: "clinic-a",
                  active: true,
                },
              ],
            }),
          ),
        },
      });
      apps.push(app);

      const res = await app.inject({
        method: "GET",
        url: "/v1/workspaces/doctor",
        headers, // 客户端声明的是 tenant-a
      });
      expect(res.statusCode).toBe(403);
      expect(res.json().error.code).toBe("WORKSPACE_ACCESS_FORBIDDEN");
    });
  });

  describe("员工邀请制与自注册禁用", () => {
    it("只有 CLINIC_ADMIN 允许发起员工邀请，DOCTOR 或 NURSE 发起被 403 阻断", async () => {
      const mockRepo: Partial<StaffIdentityLifecycleRepository> = {
        issueInvitation: vi.fn().mockResolvedValue({
          id: "inv-1",
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          email: "new-doc@clinic.local",
          role: "DOCTOR",
          invitationTokenHash: "hash-1",
          invitedBy: "clinic_admin-user-1",
          status: "PENDING",
          expiresAt: new Date(Date.now() + 72 * 3600 * 1000),
          createdAt: new Date(),
        } as StaffInvitationRecord),
      };

      // CLINIC_ADMIN 发起
      const adminApp = buildApp({
        principalResolver: {
          resolve: vi.fn().mockResolvedValue(principal("CLINIC_ADMIN")),
        },
        staffIdentityRepository: mockRepo as StaffIdentityLifecycleRepository,
      });
      apps.push(adminApp);

      const okRes = await adminApp.inject({
        method: "POST",
        url: "/v1/staff-identity/invitations",
        headers,
        payload: {
          email: "new-doc@clinic.local",
          role: "DOCTOR",
        },
      });
      expect(okRes.statusCode).toBe(200);
      expect(okRes.json().data.invitationId).toBe("inv-1");

      // DOCTOR 尝试发起
      const docApp = buildApp({
        principalResolver: {
          resolve: vi.fn().mockResolvedValue(principal("DOCTOR")),
        },
        staffIdentityRepository: mockRepo as StaffIdentityLifecycleRepository,
      });
      apps.push(docApp);

      const failRes = await docApp.inject({
        method: "POST",
        url: "/v1/staff-identity/invitations",
        headers,
        payload: {
          email: "new-nurse@clinic.local",
          role: "NURSE",
        },
      });
      expect(failRes.statusCode).toBe(403);
      expect(failRes.json().error.code).toBe("STAFF_IDENTITY_FORBIDDEN");
    });

    it("企图邀请 PLATFORM_ADMIN 被 Schema 验证拦截", async () => {
      const adminApp = buildApp({
        principalResolver: {
          resolve: vi.fn().mockResolvedValue(principal("CLINIC_ADMIN")),
        },
        staffIdentityRepository: {} as StaffIdentityLifecycleRepository,
      });
      apps.push(adminApp);

      const res = await adminApp.inject({
        method: "POST",
        url: "/v1/staff-identity/invitations",
        headers,
        payload: {
          email: "bad@clinic.local",
          role: "PLATFORM_ADMIN",
        },
      });
      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe("VALIDATION_ERROR");
    });

    it("接受已过期的邀请返回 409 INVITATION_EXPIRED", async () => {
      const token = "a".repeat(32);
      const expiredInvitation: StaffInvitationRecord = {
        id: "inv-expired",
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        email: "doc@clinic.local",
        role: "DOCTOR",
        invitationTokenHash: hashToken(token),
        invitedBy: "admin-1",
        status: "PENDING",
        expiresAt: new Date(Date.now() - 3600 * 1000), // 已过期
        createdAt: new Date(Date.now() - 75 * 3600 * 1000),
        acceptedAt: null,
        acceptedSubject: null,
      };

      const mockRepo: Partial<StaffIdentityLifecycleRepository> = {
        findInvitationByTokenHash: vi.fn().mockResolvedValue(expiredInvitation),
      };

      const verifiedResolver = new SyntheticVerifiedIdentityResolver(
        syntheticVerifiedIdentity(),
      );

      const app = buildApp({
        principalResolver: {
          resolve: vi.fn().mockResolvedValue(principal("CLINIC_ADMIN")),
        },
        verifiedIdentityResolver: verifiedResolver,
        staffIdentityRepository: mockRepo as StaffIdentityLifecycleRepository,
      });
      apps.push(app);

      const res = await app.inject({
        method: "POST",
        url: "/v1/staff-identity/invitations/accept",
        headers,
        payload: { token },
      });
      expect(res.statusCode).toBe(409);
      expect(res.json().error.code).toBe("INVITATION_EXPIRED");
    });
  });

  describe("会话即时吊销与账号禁用", () => {
    it("会话被吊销后，后续调用返回 401 SESSION_REVOKED", async () => {
      const revokedSession: StaffSessionRecord = {
        id: "sess-revoked",
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        subjectId: "doctor-user-1",
        identitySessionHash: "hash-sess",
        issuedAt: new Date(Date.now() - 3600 * 1000),
        expiresAt: new Date(Date.now() + 10 * 3600 * 1000),
        revokedAt: new Date(Date.now() - 60 * 1000),
        revokedReason: "ADMIN_REVOKED",
        revokedBy: "admin-1",
        mfaVerifiedAt: null,
      };

      const mockRepo: Partial<StaffIdentityLifecycleRepository> = {
        findSessionByIdentitySessionHash: vi
          .fn()
          .mockResolvedValue(revokedSession),
        findSessionByResumeTokenHash: vi.fn().mockResolvedValue(revokedSession),
      };

      const app = buildApp({
        principalResolver: {
          resolve: vi.fn().mockResolvedValue(principal("DOCTOR")),
        },
        staffIdentityRepository: mockRepo as StaffIdentityLifecycleRepository,
      });
      apps.push(app);

      const res = await app.inject({
        method: "GET",
        url: "/v1/staff-identity/sessions/current",
        headers,
      });
      expect(res.statusCode).toBe(401);
      expect(res.json().error.code).toBe("SESSION_REVOKED");
    });
  });

  describe("平台管理员管理面隔离与临床数据隔离", () => {
    it("普通员工调用平台租户管理端点被 403 阻断", async () => {
      const app = buildApp({
        principalResolver: {
          resolve: vi.fn().mockResolvedValue(principal("DOCTOR")),
        },
      });
      apps.push(app);

      const res = await app.inject({
        method: "POST",
        url: "/v1/platform-admin/tenants",
        headers,
        payload: {
          tenantId: "new-tenant",
          clinicId: "new-clinic",
          tenantDisplayName: "新租户",
          clinicDisplayName: "新诊所",
        },
      });
      expect(res.statusCode).toBe(403);
      expect(res.json().error.code).toBe("PLATFORM_ADMIN_ACCESS_FORBIDDEN");
    });

    it("PLATFORM_ADMIN 尝试检索患者等临床数据被 403 严格阻断", async () => {
      const app = buildApp({
        principalResolver: {
          resolve: vi.fn().mockResolvedValue(principal("PLATFORM_ADMIN")),
        },
        clinicalGateway: {} as unknown as ClinicalGateway,
      });
      apps.push(app);

      const res = await app.inject({
        method: "GET",
        url: "/v1/patients/search",
        headers: {
          "x-tenant-id": "tenant-a",
          "x-clinic-id": "clinic-a",
          "x-correlation-id": "plat-pat-1",
        },
        query: { q: "张三" },
      });
      expect(res.statusCode).toBe(403);
      expect(res.json().error.code).toBe("CLINICAL_ACCESS_FORBIDDEN");
    });
  });

  describe("处方签发与发药核验两权分立硬性阻断", () => {
    it("非医生角色（NURSE、CLINIC_ADMIN、PLATFORM_ADMIN）尝试签署处方被 403 严格阻断", async () => {
      for (const forbiddenRole of [
        "NURSE",
        "CLINIC_ADMIN",
        "PLATFORM_ADMIN",
      ] as const) {
        const app = buildApp({
          principalResolver: {
            resolve: vi.fn().mockResolvedValue(principal(forbiddenRole)),
          },
          clinicalGateway: {} as unknown as ClinicalGateway,
          prescriptionDraftRepository:
            {} as unknown as PrescriptionDraftRepository,
        });
        apps.push(app);

        const res = await app.inject({
          method: "POST",
          url: "/v1/encounters/enc-1/prescription-sign",
          headers: {
            ...headers,
            "idempotency-key": "sign-idem-1",
          },
          payload: { expectedVersion: 1 },
        });
        expect(res.statusCode).toBe(403);
        expect(res.json().error.code).toBe("PRESCRIPTION_SIGN_FORBIDDEN");
      }
    });

    it("CLINIC_ADMIN 或 PLATFORM_ADMIN 尝试调用发药核验被 403 严格阻断", async () => {
      for (const forbiddenRole of ["CLINIC_ADMIN", "PLATFORM_ADMIN"] as const) {
        const app = buildApp({
          principalResolver: {
            resolve: vi.fn().mockResolvedValue(principal(forbiddenRole)),
          },
          clinicalGateway: {} as unknown as ClinicalGateway,
          prescriptionDraftRepository:
            {} as unknown as PrescriptionDraftRepository,
          dispenseVerificationRepository:
            {} as unknown as DispenseVerificationRepository,
          erpNextInventoryReader: {} as unknown as ErpNextInventoryReader,
          clinicalDrugErpMappingRepository:
            {} as unknown as ClinicalDrugErpMappingRepository,
        });
        apps.push(app);

        const res = await app.inject({
          method: "POST",
          url: "/v1/encounters/enc-1/dispense-verification",
          headers: {
            ...headers,
            "idempotency-key": "disp-idem-1",
          },
          payload: {
            prescriptionDraftId: "draft-1",
            encounterId: "enc-1",
            patientId: "pat-1",
          },
        });
        expect(res.statusCode).toBe(403);
        expect(res.json().error.code).toBe("DISPENSE_ACCESS_FORBIDDEN");
      }
    });
  });
});
