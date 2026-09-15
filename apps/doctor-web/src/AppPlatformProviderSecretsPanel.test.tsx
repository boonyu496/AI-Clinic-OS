import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PlatformProviderSecretsPanel } from "./AppPlatformProviderSecretsPanel";
import type { PlatformClinicRecord } from "./api/clinic-api";

const api = vi.hoisted(() => ({
  getPlatformClinicCapabilityStatus: vi.fn(),
  putPlatformProviderSecret: vi.fn(),
  assignPlatformClinicCapability: vi.fn(),
  setPlatformClinicCapabilityEnabled: vi.fn(),
  verifyPlatformClinicBindings: vi.fn(),
}));

vi.mock("./api/clinic-api", () => api);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function clinicRecord(
  overrides: Partial<PlatformClinicRecord> = {},
): PlatformClinicRecord {
  return {
    tenantId: "tenant-a",
    clinicId: "clinic-a",
    tenantDisplayName: "测试租户",
    clinicDisplayName: "测试诊所",
    timezone: "Asia/Shanghai",
    status: "ACTIVE",
    statusVersion: 4,
    binding: {
      medplumOrganizationRef: "Organization/test",
      erpCompanyRef: "TEST",
      verifiedAt: "2026-09-14T00:00:00.000Z",
      provenance: "PLATFORM_VERIFIED",
    },
    suspensionReason: null,
    createdAt: "2026-09-14T00:00:00.000Z",
    updatedAt: "2026-09-14T00:00:00.000Z",
    ...overrides,
  };
}

function mockEmptyCapabilities() {
  api.getPlatformClinicCapabilityStatus.mockResolvedValue({
    asrConfigured: false,
    llmConfigured: false,
    asr: {
      kind: "ASR_TRANSCRIPTION",
      state: "UNAVAILABLE",
      vendorDisplayName: null,
      version: null,
      updatedAt: null,
    },
    llm: {
      kind: "LLM_NOTE_DRAFT",
      state: "UNAVAILABLE",
      vendorDisplayName: null,
      version: null,
      updatedAt: null,
    },
  });
}

describe("PlatformProviderSecretsPanel", () => {
  it("submits iFlytek ASR and DeepSeek LLM separately and clears secrets", async () => {
    mockEmptyCapabilities();
    api.putPlatformProviderSecret.mockResolvedValue({
      kind: "ASR_TRANSCRIPTION",
      vendor: "IFLYTEK",
      configured: true,
      version: 1,
      assigned: true,
      displayName: "科大讯飞 录音文件转写",
    });
    render(<PlatformProviderSecretsPanel selectedClinic={clinicRecord()} />);
    expect(await screen.findByText(/clinic-a/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("AppID"), {
      target: { value: "synthetic1" },
    });
    fireEvent.change(screen.getByLabelText("接口密钥"), {
      target: { value: "synthetic-iflytek-key" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保管讯飞转写密钥" }));
    await waitFor(() => {
      expect(api.putPlatformProviderSecret).toHaveBeenCalledWith({
        kind: "ASR_TRANSCRIPTION",
        vendor: "IFLYTEK",
        appId: "synthetic1",
        apiKey: "synthetic-iflytek-key",
        processingRegion: "CN",
        targetTenantId: "tenant-a",
        assignClinicId: "clinic-a",
      });
    });
    expect(screen.getByLabelText("接口密钥")).toHaveValue("");
    expect(
      screen.queryByDisplayValue("synthetic-iflytek-key"),
    ).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("API Key"), {
      target: { value: "synthetic-deepseek-key" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保管大模型密钥" }));
    await waitFor(() => {
      expect(api.putPlatformProviderSecret).toHaveBeenCalledWith({
        kind: "LLM_NOTE_DRAFT",
        vendor: "DEEPSEEK",
        apiKey: "synthetic-deepseek-key",
        processingRegion: "CN",
        endpoint: "https://api.deepseek.com/v1",
        targetTenantId: "tenant-a",
        assignClinicId: "clinic-a",
      });
    });
    expect(screen.getByLabelText("API Key")).toHaveValue("");
  });

  it("keeps save disabled and explains why until the clinic is platform-verified", () => {
    render(
      <PlatformProviderSecretsPanel
        selectedClinic={clinicRecord({
          binding: {
            medplumOrganizationRef: "legacy:unverified:medplum:clinic-a",
            erpCompanyRef: "legacy:unverified:erp:clinic-a",
            verifiedAt: null,
            provenance: "LEGACY_UNVERIFIED",
          },
        })}
      />,
    );

    fireEvent.change(screen.getByLabelText("AppID"), {
      target: { value: "synthetic1" },
    });
    fireEvent.change(screen.getByLabelText("接口密钥"), {
      target: { value: "synthetic-iflytek-key" },
    });
    fireEvent.change(screen.getByLabelText("API Key"), {
      target: { value: "synthetic-deepseek-key" },
    });

    expect(
      screen.getByRole("button", { name: "保管讯飞转写密钥" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "保管大模型密钥" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "确认绑定已核验" }),
    ).toBeEnabled();
    expect(screen.getAllByText(/尚未完成平台绑定核验/).length).toBeGreaterThan(
      0,
    );
    expect(api.putPlatformProviderSecret).not.toHaveBeenCalled();
  });

  it("enables secret save after the platform admin verifies an active legacy clinic", async () => {
    mockEmptyCapabilities();
    const unverified = clinicRecord({
      binding: {
        medplumOrganizationRef: "legacy:unverified:medplum:clinic-a",
        erpCompanyRef: "legacy:unverified:erp:clinic-a",
        verifiedAt: null,
        provenance: "LEGACY_UNVERIFIED",
      },
    });
    api.verifyPlatformClinicBindings.mockResolvedValue(
      clinicRecord({
        statusVersion: 5,
        binding: {
          medplumOrganizationRef: "legacy:unverified:medplum:clinic-a",
          erpCompanyRef: "legacy:unverified:erp:clinic-a",
          verifiedAt: "2026-09-14T11:00:00.000Z",
          provenance: "PLATFORM_VERIFIED",
        },
      }),
    );
    const onClinicChange = vi.fn();
    render(
      <PlatformProviderSecretsPanel
        selectedClinic={unverified}
        onClinicChange={onClinicChange}
      />,
    );

    fireEvent.change(screen.getByLabelText("AppID"), {
      target: { value: "synthetic1" },
    });
    fireEvent.change(screen.getByLabelText("接口密钥"), {
      target: { value: "synthetic-iflytek-key" },
    });
    fireEvent.click(screen.getByRole("button", { name: "确认绑定已核验" }));

    await waitFor(() =>
      expect(api.verifyPlatformClinicBindings).toHaveBeenCalledWith({
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        expectedVersion: 4,
        verificationNote:
          "确认当前诊所已有的 Medplum 与 ERP 绑定可用于保管供应商密钥。",
      }),
    );
    expect(onClinicChange).toHaveBeenCalled();
    expect(
      await screen.findByRole("button", { name: "保管讯飞转写密钥" }),
    ).toBeEnabled();
  });

  it("enables ASR save with AppID and 接口密钥 and does not require APISecret", async () => {
    mockEmptyCapabilities();
    render(<PlatformProviderSecretsPanel selectedClinic={clinicRecord()} />);
    expect(await screen.findByText(/clinic-a/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("AppID"), {
      target: { value: "synthetic1" },
    });
    expect(
      screen.getByRole("button", { name: "保管讯飞转写密钥" }),
    ).toBeDisabled();
    expect(
      screen.getByText(
        "AppID 与接口密钥均须至少 8 个字符后才能保管。录音文件转写没有 APISecret，可留空。",
      ),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("接口密钥"), {
      target: { value: "synthetic-iflytek-key" },
    });
    expect(
      screen.getByRole("button", { name: "保管讯飞转写密钥" }),
    ).toBeEnabled();
  });

  it("separates clinic verification, secret custody, and capability assignment", async () => {
    mockEmptyCapabilities();
    render(<PlatformProviderSecretsPanel selectedClinic={clinicRecord()} />);
    expect(
      await screen.findByText("第 1 步 · 选择诊所并核验绑定"),
    ).toBeInTheDocument();
    expect(screen.getByText("第 2 步 · 保管语音转写配置")).toBeInTheDocument();
    expect(
      screen.getByText("第 2 步 · 保管病历草稿大模型配置"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("第 3 步 · 分配或停用诊所能力"),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("button", { name: "恢复/分配讯飞能力" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/保管与分配是两个独立步骤/)).toBeInTheDocument();
  });
});
