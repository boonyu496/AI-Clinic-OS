import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PlatformProviderSecretsPanel } from "./AppPlatformProviderSecretsPanel";

const api = vi.hoisted(() => ({
  getPlatformClinicCapabilityStatus: vi.fn(),
  putPlatformProviderSecret: vi.fn(),
  assignPlatformClinicCapability: vi.fn(),
  setPlatformClinicCapabilityEnabled: vi.fn(),
}));

vi.mock("./api/clinic-api", () => api);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("PlatformProviderSecretsPanel", () => {
  it("submits iFlytek ASR and DeepSeek LLM separately and clears secrets", async () => {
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
    api.putPlatformProviderSecret.mockResolvedValue({
      kind: "ASR_TRANSCRIPTION",
      vendor: "IFLYTEK",
      configured: true,
      version: 1,
      assigned: true,
      displayName: "科大讯飞 录音文件转写",
    });
    render(
      <PlatformProviderSecretsPanel
        selectedClinic={{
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
        }}
      />,
    );
    expect(await screen.findByText(/clinic-a/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("AppID"), {
      target: { value: "synthetic1" },
    });
    fireEvent.change(screen.getByLabelText("APIKey"), {
      target: { value: "synthetic-iflytek-key" },
    });
    fireEvent.change(screen.getByLabelText("APISecret"), {
      target: { value: "synthetic-iflytek-secret" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保管讯飞转写密钥" }));
    await waitFor(() => {
      expect(api.putPlatformProviderSecret).toHaveBeenCalledWith({
        kind: "ASR_TRANSCRIPTION",
        vendor: "IFLYTEK",
        appId: "synthetic1",
        apiKey: "synthetic-iflytek-key",
        apiSecret: "synthetic-iflytek-secret",
        processingRegion: "CN",
        targetTenantId: "tenant-a",
        assignClinicId: "clinic-a",
      });
    });
    expect(screen.getByLabelText("APISecret")).toHaveValue("");
    expect(
      screen.queryByDisplayValue("synthetic-iflytek-secret"),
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
});
