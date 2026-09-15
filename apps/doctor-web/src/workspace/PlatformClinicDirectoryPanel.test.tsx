import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PlatformClinicDirectoryPanel } from "./PlatformClinicDirectoryPanel";

const api = vi.hoisted(() => ({
  getPlatformTenantClinics: vi.fn(),
  createPlatformTenantClinic: vi.fn(),
  bindPlatformClinicExternalSystems: vi.fn(),
  verifyPlatformClinicBindings: vi.fn(),
  transitionPlatformClinic: vi.fn(),
}));

vi.mock("../api/clinic-api", () => api);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("PlatformClinicDirectoryPanel", () => {
  it("creates a pending tenant and primary clinic without claiming activation", async () => {
    api.getPlatformTenantClinics.mockResolvedValue([]);
    const clinic = {
      tenantId: "tenant-new",
      clinicId: "clinic-new",
      tenantDisplayName: "新租户",
      clinicDisplayName: "新诊所",
      timezone: "Asia/Shanghai",
      status: "PENDING_CONFIGURATION" as const,
      statusVersion: 1,
      binding: {
        medplumOrganizationRef: null,
        erpCompanyRef: null,
        verifiedAt: null,
        provenance: "PLATFORM_MANAGED_UNVERIFIED" as const,
      },
      suspensionReason: null,
      createdAt: "2026-09-14T00:00:00.000Z",
      updatedAt: "2026-09-14T00:00:00.000Z",
    };
    api.createPlatformTenantClinic.mockResolvedValue({
      clinic,
      replayed: false,
    });
    const onSelectClinic = vi.fn();
    render(<PlatformClinicDirectoryPanel onSelectClinic={onSelectClinic} />);

    fireEvent.change(screen.getByLabelText("租户 ID"), {
      target: { value: "tenant-new" },
    });
    fireEvent.change(screen.getByLabelText("租户名称"), {
      target: { value: "新租户" },
    });
    fireEvent.change(screen.getByLabelText("诊所 ID"), {
      target: { value: "clinic-new" },
    });
    fireEvent.change(screen.getByLabelText("诊所名称"), {
      target: { value: "新诊所" },
    });
    fireEvent.click(screen.getByRole("button", { name: "创建待配置诊所" }));

    await waitFor(() =>
      expect(api.createPlatformTenantClinic).toHaveBeenCalledWith(
        expect.objectContaining({
          tenantId: "tenant-new",
          clinicId: "clinic-new",
          timezone: "Asia/Shanghai",
        }),
      ),
    );
    expect(onSelectClinic).toHaveBeenCalledWith(clinic);
  });

  it("lets an active legacy clinic verify bindings without deactivating", async () => {
    const clinic = {
      tenantId: "tenant-local",
      clinicId: "clinic-local",
      tenantDisplayName: "本地租户",
      clinicDisplayName: "本地诊所",
      timezone: "Asia/Shanghai",
      status: "ACTIVE" as const,
      statusVersion: 5,
      binding: {
        medplumOrganizationRef: "legacy:unverified:medplum:clinic-local",
        erpCompanyRef: "legacy:unverified:erp:clinic-local",
        verifiedAt: null,
        provenance: "LEGACY_UNVERIFIED" as const,
      },
      suspensionReason: null,
      createdAt: "2026-09-14T00:00:00.000Z",
      updatedAt: "2026-09-14T00:00:00.000Z",
    };
    api.getPlatformTenantClinics.mockResolvedValue([clinic]);
    api.verifyPlatformClinicBindings.mockResolvedValue({
      ...clinic,
      statusVersion: 6,
      binding: {
        ...clinic.binding,
        verifiedAt: "2026-09-14T10:00:00.000Z",
        provenance: "PLATFORM_VERIFIED",
      },
    });
    const onSelectClinic = vi.fn();
    render(
      <PlatformClinicDirectoryPanel
        selectedClinic={clinic}
        onSelectClinic={onSelectClinic}
      />,
    );

    expect(await screen.findByText("历史导入未核验")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "确认绑定已核验" }),
    ).toBeEnabled();

    fireEvent.change(screen.getByLabelText("操作原因或核验说明"), {
      target: { value: "existing synthetic clinic bindings confirmed" },
    });
    fireEvent.click(screen.getByRole("button", { name: "确认绑定已核验" }));

    await waitFor(() =>
      expect(api.verifyPlatformClinicBindings).toHaveBeenCalledWith({
        tenantId: "tenant-local",
        clinicId: "clinic-local",
        expectedVersion: 5,
        verificationNote: "existing synthetic clinic bindings confirmed",
      }),
    );
    expect(api.transitionPlatformClinic).not.toHaveBeenCalled();
  });
});
