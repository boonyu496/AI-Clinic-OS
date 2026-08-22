import { afterEach, describe, expect, it, vi } from "vitest";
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
