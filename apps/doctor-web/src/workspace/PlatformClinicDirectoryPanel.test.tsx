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
  getPlatformClinicMedicalProfile: vi.fn(),
  putPlatformClinicMedicalProfile: vi.fn(),
}));

vi.mock("../api/clinic-api", () => api);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const unconfiguredMedicalProfile = {
  configured: false,
  medicineType: null,
  rxModes: [],
  knowledgeDomains: [],
  safetyRulePacks: [],
  knowledgeProfileId: null,
  diagnosisSystems: ["http://hl7.org/fhir/sid/icd-10"],
  unconfiguredBanner: "医学类型未配置。",
  version: 0,
  updatedAt: null,
  updatedBy: null,
};

describe("PlatformClinicDirectoryPanel", () => {
  it("creates a pending tenant and primary clinic without claiming activation", async () => {
    api.getPlatformTenantClinics.mockResolvedValue([]);
    api.getPlatformClinicMedicalProfile.mockResolvedValue(
      unconfiguredMedicalProfile,
    );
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
    api.getPlatformClinicMedicalProfile.mockResolvedValue(
      unconfiguredMedicalProfile,
    );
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

  it("lets a platform admin assign a frozen western medical type", async () => {
    const clinic = {
      tenantId: "tenant-local",
      clinicId: "clinic-local",
      tenantDisplayName: "本地租户",
      clinicDisplayName: "本地诊所",
      timezone: "Asia/Shanghai",
      status: "ACTIVE" as const,
      statusVersion: 5,
      binding: {
        medplumOrganizationRef: "Organization/local",
        erpCompanyRef: "LOCAL",
        verifiedAt: "2026-09-14T10:00:00.000Z",
        provenance: "PLATFORM_VERIFIED" as const,
      },
      suspensionReason: null,
      createdAt: "2026-09-14T00:00:00.000Z",
      updatedAt: "2026-09-14T00:00:00.000Z",
    };
    api.getPlatformTenantClinics.mockResolvedValue([clinic]);
    api.getPlatformClinicMedicalProfile.mockResolvedValue(
      unconfiguredMedicalProfile,
    );
    api.putPlatformClinicMedicalProfile.mockResolvedValue({
      profile: {
        ...unconfiguredMedicalProfile,
        configured: true,
        medicineType: "WESTERN",
        rxModes: ["WESTERN_RX", "TCM_PATENT_RX"],
        knowledgeProfileId: "clinic.p0.western-default.v1",
        unconfiguredBanner: null,
        version: 1,
      },
      replayed: false,
    });
    render(
      <PlatformClinicDirectoryPanel
        selectedClinic={clinic}
        onSelectClinic={vi.fn()}
      />,
    );
    expect(await screen.findByText("未配置")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("诊所医学类型"), {
      target: { value: "WESTERN" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存医学类型" }));
    await waitFor(() =>
      expect(api.putPlatformClinicMedicalProfile).toHaveBeenCalledWith(
        expect.objectContaining({
          tenantId: "tenant-local",
          clinicId: "clinic-local",
          medicineType: "WESTERN",
          expectedVersion: 0,
        }),
      ),
    );
    expect(
      screen.getAllByText("西医诊所").some((node) => node.tagName === "DD"),
    ).toBe(true);
  });
});
