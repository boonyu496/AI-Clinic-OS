import {
  cleanup,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ScribeRuntimePanel } from "./AppScribeRuntimePanel";

const api = vi.hoisted(() => ({
  getClinicScribeRuntime: vi.fn(),
  registerClinicScribeConsentMaterial: vi.fn(),
}));

vi.mock("./api/clinic-api", () => api);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ScribeRuntimePanel", () => {
  it("shows desensitized capability names and has no secret form", async () => {
    api.getClinicScribeRuntime.mockResolvedValue({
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
      consentApproved: false,
      processingRegion: "CN",
      runtimeLocked: true,
    });
    render(<ScribeRuntimePanel />);

    expect(await screen.findAllByText("未配置")).toHaveLength(2);
    expect(screen.queryByLabelText("密钥")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "交服务器保管" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("synthetic-asr-key-never-echo"),
    ).not.toBeInTheDocument();
  });
});
