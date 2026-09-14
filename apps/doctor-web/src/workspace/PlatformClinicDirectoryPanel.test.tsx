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
});
