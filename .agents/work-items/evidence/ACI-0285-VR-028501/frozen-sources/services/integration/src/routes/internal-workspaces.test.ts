import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../app.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import { getInternalWorkspaceShell } from "../domain/authorization-workspace-shell.js";

const apps: ReturnType<typeof buildApp>[] = [];
const headers = {
  "x-tenant-id": "tenant-a",
  "x-clinic-id": "clinic-a",
  "x-correlation-id": "workspace-shell-1",
};

function principal(
  role: AuthenticatedPrincipal["roleAssignments"][number]["role"],
  overrides: Partial<AuthenticatedPrincipal> = {},
): AuthenticatedPrincipal {
  const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };
  return {
    id: `${role.toLowerCase()}-1`,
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

describe("internal workspace shells", () => {
  it.each([
    {
      url: "/v1/workspaces/platform-admin",
      role: "PLATFORM_ADMIN" as const,
      workspaceId: "platform-admin" as const,
    },
    {
      url: "/v1/workspaces/clinic-admin",
      role: "CLINIC_ADMIN" as const,
      workspaceId: "clinic-admin" as const,
    },
    {
      url: "/v1/workspaces/doctor",
      role: "DOCTOR" as const,
      workspaceId: "doctor" as const,
    },
    {
      url: "/v1/workspaces/nurse",
      role: "NURSE" as const,
      workspaceId: "nurse" as const,
    },
  ])(
    "returns a protected empty shell for $workspaceId without patient data",
    async ({ url, role, workspaceId }) => {
      const app = buildApp({
        principalResolver: {
          resolve: vi.fn().mockResolvedValue(principal(role)),
        },
      });
      apps.push(app);

      const response = await app.inject({ method: "GET", url, headers });
      const body = response.json() as {
        data: { shell: ReturnType<typeof getInternalWorkspaceShell> };
        correlationId: string;
      };

      expect(response.statusCode).toBe(200);
      expect(body).toEqual({
        data: { shell: getInternalWorkspaceShell(workspaceId) },
        correlationId: "workspace-shell-1",
      });
      expect(body.data.shell.containsPatientData).toBe(false);
      expect(body.data.shell.businessPagesReady).toBe(false);
      expect(body.data.shell.sourceOfTruth).toBe("NOT_SYSTEM_OF_RECORD");
    },
  );

  it("fails closed when identity is unconfigured", async () => {
    const app = buildApp();
    apps.push(app);
    const response = await app.inject({
      method: "GET",
      url: "/v1/workspaces/doctor",
      headers,
    });
    expect(response.statusCode).toBe(503);
    expect(response.json().error.code).toBe("WORKSPACE_IDENTITY_UNCONFIGURED");
  });

  it("returns 400 when tenant or clinic scope headers are missing", async () => {
    const app = buildApp({
      principalResolver: {
        resolve: vi.fn().mockResolvedValue(principal("DOCTOR")),
      },
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/workspaces/doctor",
      headers: { "x-correlation-id": "workspace-shell-1" },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe("VALIDATION_ERROR");
  });

  it("denies cross-tenant access before returning a shell", async () => {
    const app = buildApp({
      principalResolver: {
        resolve: vi.fn().mockResolvedValue(
          principal("DOCTOR", {
            roleAssignments: [
              {
                role: "DOCTOR",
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
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/workspaces/doctor",
      headers,
    });

    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe("WORKSPACE_ACCESS_FORBIDDEN");
  });

  it("denies cross-clinic access before returning a shell", async () => {
    const app = buildApp({
      principalResolver: {
        resolve: vi.fn().mockResolvedValue(principal("NURSE")),
      },
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/workspaces/nurse",
      headers: {
        ...headers,
        "x-clinic-id": "clinic-b",
      },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe("WORKSPACE_ACCESS_FORBIDDEN");
  });

  it("ignores a caller-reported role header and uses the trusted principal", async () => {
    const app = buildApp({
      principalResolver: {
        resolve: vi.fn().mockResolvedValue(principal("NURSE")),
      },
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/workspaces/doctor",
      headers: { ...headers, "x-role": "DOCTOR" },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe("WORKSPACE_ACCESS_FORBIDDEN");
  });

  it.each([
    {
      url: "/v1/workspaces/platform-admin",
      role: "DOCTOR" as const,
    },
    {
      url: "/v1/workspaces/clinic-admin",
      role: "NURSE" as const,
    },
    {
      url: "/v1/workspaces/doctor",
      role: "CLINIC_ADMIN" as const,
    },
    {
      url: "/v1/workspaces/nurse",
      role: "PLATFORM_ADMIN" as const,
    },
    {
      url: "/v1/workspaces/doctor",
      role: "NURSE" as const,
    },
    {
      url: "/v1/workspaces/platform-admin",
      role: "CLINIC_ADMIN" as const,
    },
  ])("denies $role on $url", async ({ url, role }) => {
    const app = buildApp({
      principalResolver: {
        resolve: vi.fn().mockResolvedValue(principal(role)),
      },
    });
    apps.push(app);

    const response = await app.inject({ method: "GET", url, headers });

    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe("WORKSPACE_ACCESS_FORBIDDEN");
  });

  it("denies a doctor without physician qualification from the doctor shell", async () => {
    const app = buildApp({
      principalResolver: {
        resolve: vi
          .fn()
          .mockResolvedValue(
            principal("DOCTOR", { clinicalQualifications: [] }),
          ),
      },
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/workspaces/doctor",
      headers,
    });

    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe("WORKSPACE_ACCESS_FORBIDDEN");
  });

  it("denies inactive membership even with an active role", async () => {
    const app = buildApp({
      principalResolver: {
        resolve: vi.fn().mockResolvedValue(
          principal("NURSE", {
            clinicMemberships: [
              { tenantId: "tenant-a", clinicId: "clinic-a", active: false },
            ],
          }),
        ),
      },
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/workspaces/nurse",
      headers,
    });

    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe("WORKSPACE_ACCESS_FORBIDDEN");
  });

  it("denies an inactive role assignment even with active membership", async () => {
    const app = buildApp({
      principalResolver: {
        resolve: vi.fn().mockResolvedValue(
          principal("CLINIC_ADMIN", {
            roleAssignments: [
              {
                role: "CLINIC_ADMIN",
                tenantId: "tenant-a",
                clinicId: "clinic-a",
                active: false,
              },
            ],
          }),
        ),
      },
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/workspaces/clinic-admin",
      headers,
    });

    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe("WORKSPACE_ACCESS_FORBIDDEN");
  });

  it("denies an AI principal without clinic roles", async () => {
    const app = buildApp({
      principalResolver: {
        resolve: vi.fn().mockResolvedValue({
          id: "ai-1",
          roleAssignments: [],
          clinicMemberships: [
            { tenantId: "tenant-a", clinicId: "clinic-a", active: true },
          ],
          clinicalQualifications: [],
        }),
      },
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/workspaces/clinic-admin",
      headers,
    });

    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe("WORKSPACE_ACCESS_FORBIDDEN");
  });
});
