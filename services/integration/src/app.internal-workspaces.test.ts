import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "./app.js";
import type { AuthenticatedPrincipal } from "./domain/authorization.js";
import type { PrincipalResolver } from "./ports/principal-resolver.js";

const apps: ReturnType<typeof buildApp>[] = [];
const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };
const headers = {
  "x-tenant-id": scope.tenantId,
  "x-clinic-id": scope.clinicId,
  "x-correlation-id": "workspace-shell-1",
};

function principal(
  overrides: Partial<AuthenticatedPrincipal> = {},
): AuthenticatedPrincipal {
  return {
    id: "doctor-1",
    roleAssignments: [{ role: "DOCTOR", ...scope, active: true }],
    clinicMemberships: [{ ...scope, active: true }],
    clinicalQualifications: [{ type: "PHYSICIAN", ...scope, active: true }],
    ...overrides,
  };
}

function resolver(
  resolvedPrincipal: AuthenticatedPrincipal,
): PrincipalResolver {
  return {
    resolve: vi.fn().mockResolvedValue(resolvedPrincipal),
  };
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map(async (app) => app.close()));
});

describe("internal workspace route shells", () => {
  it("allows a qualified doctor into the doctor protected shell in the exact clinic scope", async () => {
    const app = buildApp({ principalResolver: resolver(principal()) });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/internal-workspaces/doctor",
      headers,
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers["x-correlation-id"]).toBe("workspace-shell-1");
    expect(response.json()).toEqual({
      data: {
        workspace: {
          id: "doctor",
          route: "/doctor",
          state: "PROTECTED_SHELL",
        },
      },
      correlationId: "workspace-shell-1",
    });
  });

  it("keeps the platform-admin shell fail-closed without consulting clinic roles", async () => {
    const resolve = vi.fn().mockResolvedValue(
      principal({
        roleAssignments: [{ role: "CLINIC_ADMIN", ...scope, active: true }],
        clinicalQualifications: [],
      }),
    );
    const app = buildApp({ principalResolver: { resolve } });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/internal-workspaces/platform-admin",
      headers: {
        "x-correlation-id": "workspace-shell-1",
        "x-role": "CLINIC_ADMIN",
      },
    });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({
      error: {
        code: "PLATFORM_ADMIN_IDENTITY_UNCONFIGURED",
        message: "平台管理员身份模型尚未配置。",
        correlationId: "workspace-shell-1",
        retryable: false,
      },
    });
    expect(resolve).not.toHaveBeenCalled();
  });

  it.each([
    { workspace: "clinic-admin", route: "/clinic-admin", role: "CLINIC_ADMIN" },
    { workspace: "nurse", route: "/nurse", role: "NURSE" },
  ] as const)(
    "allows the matching $role into the $workspace protected shell without physician qualification",
    async ({ workspace, route, role }) => {
      const app = buildApp({
        principalResolver: resolver(
          principal({
            roleAssignments: [{ role, ...scope, active: true }],
            clinicalQualifications: [],
          }),
        ),
      });
      apps.push(app);

      const response = await app.inject({
        method: "GET",
        url: `/v1/internal-workspaces/${workspace}`,
        headers,
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({
        data: {
          workspace: {
            id: workspace,
            route,
            state: "PROTECTED_SHELL",
          },
        },
        correlationId: "workspace-shell-1",
      });
    },
  );

  it.each([
    {
      name: "forged role header",
      resolvedPrincipal: principal({
        roleAssignments: [{ role: "NURSE", ...scope, active: true }],
        clinicalQualifications: [],
      }),
      requestHeaders: { ...headers, "x-role": "DOCTOR" },
    },
    {
      name: "cross-clinic request scope",
      resolvedPrincipal: principal(),
      requestHeaders: { ...headers, "x-clinic-id": "clinic-b" },
    },
    {
      name: "cross-tenant request scope",
      resolvedPrincipal: principal(),
      requestHeaders: { ...headers, "x-tenant-id": "tenant-b" },
    },
    {
      name: "inactive doctor role",
      resolvedPrincipal: principal({
        roleAssignments: [{ role: "DOCTOR", ...scope, active: false }],
      }),
      requestHeaders: headers,
    },
    {
      name: "inactive clinic membership",
      resolvedPrincipal: principal({
        clinicMemberships: [{ ...scope, active: false }],
      }),
      requestHeaders: headers,
    },
    {
      name: "missing physician qualification",
      resolvedPrincipal: principal({ clinicalQualifications: [] }),
      requestHeaders: headers,
    },
  ])("denies doctor shell access for $name", async (testCase) => {
    const app = buildApp({
      principalResolver: resolver(testCase.resolvedPrincipal),
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/internal-workspaces/doctor",
      headers: testCase.requestHeaders,
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual({
      error: {
        code: "INTERNAL_WORKSPACE_ACCESS_FORBIDDEN",
        message: "无权进入当前诊所的内部工作台。",
        correlationId: "workspace-shell-1",
        retryable: false,
      },
    });
    expect(response.json()).not.toHaveProperty("data");
  });

  it("fails closed when the clinic workspace identity resolver is unconfigured", async () => {
    const app = buildApp();
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/internal-workspaces/clinic-admin",
      headers,
    });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({
      error: {
        code: "INTERNAL_WORKSPACE_IDENTITY_UNCONFIGURED",
        message: "内部工作台身份校验尚未配置。",
        correlationId: "workspace-shell-1",
        retryable: false,
      },
    });
    expect(response.json()).not.toHaveProperty("data");
  });

  it.each(["patient", "__proto__", "constructor", "toString"])(
    "returns a stable not-found error for unsupported workspace %s without resolving a principal",
    async (workspace) => {
      const resolve = vi.fn().mockResolvedValue(principal());
      const app = buildApp({ principalResolver: { resolve } });
      apps.push(app);

      const response = await app.inject({
        method: "GET",
        url: `/v1/internal-workspaces/${workspace}`,
        headers,
      });

      expect(response.statusCode).toBe(404);
      expect(response.json()).toEqual({
        error: {
          code: "INTERNAL_WORKSPACE_NOT_FOUND",
          message: "内部工作台不存在。",
          correlationId: "workspace-shell-1",
          retryable: false,
        },
      });
      expect(resolve).not.toHaveBeenCalled();
    },
  );
});
