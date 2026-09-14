import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PlatformProviderSecretsPanel } from "./AppPlatformProviderSecretsPanel";

const api = vi.hoisted(() => ({
  getPlatformClinics: vi.fn(),
  putPlatformProviderSecret: vi.fn(),
}));

vi.mock("./api/clinic-api", () => api);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("PlatformProviderSecretsPanel", () => {
  it("submits iFlytek ASR and DeepSeek LLM separately and clears secrets", async () => {
    api.getPlatformClinics.mockResolvedValue([
      {
        tenantId: "tenant-a",
        clinicId: "clinic-a",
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
      },
    ]);
    api.putPlatformProviderSecret.mockResolvedValue({
      kind: "ASR_TRANSCRIPTION",
      vendor: "IFLYTEK",
      configured: true,
      version: 1,
      assigned: true,
      displayName: "科大讯飞 录音文件转写",
    });
    render(<PlatformProviderSecretsPanel />);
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
      });
    });
    expect(screen.getByLabelText("API Key")).toHaveValue("");
  });
});
