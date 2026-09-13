import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ScribeRuntimePanel } from "./AppScribeRuntimePanel";

const api = vi.hoisted(() => ({
  getClinicScribeRuntime: vi.fn(),
  putClinicProviderSecret: vi.fn(),
  registerClinicScribeConsentMaterial: vi.fn(),
}));

vi.mock("./api/clinic-api", () => api);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ScribeRuntimePanel", () => {
  it("shows configured or not-configured only and clears the password after submit", async () => {
    api.getClinicScribeRuntime
      .mockResolvedValueOnce({
        asrConfigured: false,
        llmConfigured: false,
        consentApproved: false,
        processingRegion: "CN",
        runtimeLocked: true,
      })
      .mockResolvedValueOnce({
        asrConfigured: true,
        llmConfigured: false,
        consentApproved: false,
        processingRegion: "CN",
        runtimeLocked: true,
      });
    api.putClinicProviderSecret.mockResolvedValue({
      kind: "ASR_TRANSCRIPTION",
      configured: true,
      version: 1,
    });
    render(<ScribeRuntimePanel />);

    expect(await screen.findAllByText("未配置")).toHaveLength(2);
    expect(
      screen.queryByText("synthetic-asr-key-never-echo"),
    ).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("密钥"), {
      target: { value: "synthetic-asr-key-never-echo" },
    });
    fireEvent.click(screen.getByRole("button", { name: "交服务器保管" }));

    await waitFor(() => {
      expect(api.putClinicProviderSecret).toHaveBeenCalledWith({
        kind: "ASR_TRANSCRIPTION",
        secret: "synthetic-asr-key-never-echo",
        processingRegion: "CN",
      });
    });
    expect(await screen.findByText("已配置")).toBeInTheDocument();
    expect(screen.getByLabelText("密钥")).toHaveValue("");
    expect(
      screen.queryByText("synthetic-asr-key-never-echo"),
    ).not.toBeInTheDocument();
  });
});
