import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PlatformAdminWorkspaceView } from "./PlatformAdminWorkspaceView";

const api = vi.hoisted(() => ({
  getPlatformTenantClinics: vi.fn(),
  getPlatformClinicCapabilityStatus: vi.fn(),
  putPlatformProviderSecret: vi.fn(),
  assignPlatformClinicCapability: vi.fn(),
  setPlatformClinicCapabilityEnabled: vi.fn(),
  verifyPlatformClinicBindings: vi.fn(),
}));

vi.mock("../api/clinic-api", () => api);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("PlatformAdminWorkspaceView", () => {
  it("auto-selects the first clinic for the secrets page", async () => {
    api.getPlatformTenantClinics.mockResolvedValue([
      {
        tenantId: "tenant-local",
        clinicId: "clinic-local",
        tenantDisplayName: "本地租户",
        clinicDisplayName: "本地诊所",
        timezone: "Asia/Shanghai",
        status: "ACTIVE",
        statusVersion: 5,
        binding: {
          medplumOrganizationRef: "legacy:unverified:medplum:clinic-local",
          erpCompanyRef: "legacy:unverified:erp:clinic-local",
          verifiedAt: null,
          provenance: "LEGACY_UNVERIFIED",
        },
        suspensionReason: null,
        createdAt: "2026-09-14T00:00:00.000Z",
        updatedAt: "2026-09-14T00:00:00.000Z",
      },
    ]);

    render(
      <PlatformAdminWorkspaceView
        activeNav="密钥与能力"
        readiness="ready"
      />,
    );

    expect((await screen.findAllByText(/clinic-local/)).length).toBeGreaterThan(
      0,
    );
    expect(
      screen.getByRole("button", { name: "保管讯飞转写密钥" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "确认绑定已核验" }),
    ).toBeEnabled();
    expect(screen.getAllByText(/尚未完成平台绑定核验/).length).toBeGreaterThan(
      0,
    );
  });
});
