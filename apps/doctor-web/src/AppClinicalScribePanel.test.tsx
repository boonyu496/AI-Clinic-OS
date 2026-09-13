import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ClinicalScribePanel } from "./AppClinicalScribePanel";

const api = vi.hoisted(() => ({
  getClinicalScribeCapability: vi.fn(),
  getClinicalScribeSession: vi.fn(),
  getClinicalScribeTranscript: vi.fn(),
  startClinicalScribeSession: vi.fn(),
  transitionClinicalScribeSession: vi.fn(),
  deleteClinicalScribeAudio: vi.fn(),
  transcribeClinicalScribeSession: vi.fn(),
  labelClinicalScribeSpeaker: vi.fn(),
  generateClinicalScribeNoteDraft: vi.fn(),
}));

vi.mock("./api/clinic-api", () => api);

const material = {
  version: "test-consent-v1",
  displayText:
    "测试专用：我已知晓本次问诊将录音，并可随时暂停、停止或撤回同意。",
  contentSha256: "a".repeat(64),
  syntheticTestOnly: true,
};

const session = {
  id: "session-1",
  encounterId: "encounter-1",
  status: "RECORDING" as const,
  storageState: "READY" as const,
  version: 1,
  startedAt: "2026-09-06T10:00:00.000Z",
  updatedAt: "2026-09-06T10:00:00.000Z",
  expiresAt: "2026-09-07T10:00:00.000Z",
  consent: {
    materialVersion: material.version,
    subject: "PATIENT" as const,
    method: "VERBAL" as const,
    confirmedAt: "2026-09-06T10:00:00.000Z",
  },
};

beforeEach(() => {
  api.getClinicalScribeSession.mockResolvedValue(null);
  api.getClinicalScribeTranscript.mockResolvedValue(null);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ClinicalScribePanel", () => {
  it("keeps recording closed when approved consent material is unavailable", async () => {
    api.getClinicalScribeCapability.mockResolvedValue({
      state: "UNAVAILABLE_CONSENT_MATERIAL",
      material: null,
    });

    render(<ClinicalScribePanel encounterId="encounter-1" />);

    expect(
      await screen.findByText(
        "尚无经批准、可核验版本的知情同意文本。录音保持关闭。",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "开始录音" }),
    ).not.toBeInTheDocument();
  });

  it("keeps recording closed when the ASR secret is not configured", async () => {
    api.getClinicalScribeCapability.mockResolvedValue({
      state: "UNAVAILABLE_PROVIDER_SECRET",
      mode: "MANUAL_WORKFLOW_ONLY",
      manualDraftAllowed: true,
      material: null,
    });
    render(<ClinicalScribePanel encounterId="encounter-1" />);
    expect(
      await screen.findByText(
        "转写密钥尚未在诊所管理后台配置。录音保持关闭，请继续手工病历。",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "开始录音" }),
    ).not.toBeInTheDocument();
  });

  it("requires explicit confirmation and sends the displayed material identity", async () => {
    api.getClinicalScribeCapability.mockResolvedValue({
      state: "READY",
      material,
    });
    api.startClinicalScribeSession.mockResolvedValue(session);
    render(<ClinicalScribePanel encounterId="encounter-1" />);

    const start = await screen.findByRole("button", { name: "开始录音" });
    expect(start).toBeDisabled();
    expect(screen.getByText(material.displayText)).toBeInTheDocument();
    expect(
      screen.getByText("测试材料：不得用于真实患者或真实录音。"),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("checkbox", {
        name: "我已向上述主体展示并说明此版本文本，且已获得明确同意。",
      }),
    );
    fireEvent.click(start);

    await waitFor(() =>
      expect(api.startClinicalScribeSession).toHaveBeenCalled(),
    );
    expect(api.startClinicalScribeSession).toHaveBeenCalledWith(
      expect.objectContaining({
        encounterId: "encounter-1",
        consent: expect.objectContaining({
          materialVersion: material.version,
          materialContentSha256: material.contentSha256,
          explicitlyConfirmed: true,
        }),
      }),
    );
    expect(await screen.findByText("● 录音中")).toBeInTheDocument();
  });

  it("uses optimistic versioning when pausing an active session", async () => {
    api.getClinicalScribeCapability.mockResolvedValue({
      state: "READY",
      material,
    });
    api.getClinicalScribeSession.mockResolvedValue(session);
    api.transitionClinicalScribeSession.mockResolvedValue({
      ...session,
      status: "PAUSED",
      version: 2,
    });
    render(<ClinicalScribePanel encounterId="encounter-1" />);

    fireEvent.click(await screen.findByRole("button", { name: "暂停" }));

    await waitFor(() =>
      expect(api.transitionClinicalScribeSession).toHaveBeenCalledWith(
        expect.objectContaining({
          encounterId: "encounter-1",
          sessionId: "session-1",
          action: "PAUSE",
          expectedVersion: 1,
        }),
      ),
    );
    expect(await screen.findByText("● 已暂停")).toBeInTheDocument();
  });

  it("keeps manual charting available when transcription is locked", async () => {
    api.getClinicalScribeCapability.mockResolvedValue({
      state: "READY",
      material,
    });
    api.getClinicalScribeSession.mockResolvedValue({
      ...session,
      status: "STOPPED",
    });
    api.transcribeClinicalScribeSession.mockRejectedValue(
      new Error("批量转写不可用，请继续手工记录。"),
    );
    render(<ClinicalScribePanel encounterId="encounter-1" />);

    fireEvent.click(await screen.findByRole("button", { name: "生成转写" }));

    expect(
      await screen.findByText(
        /批量转写不可用，请继续手工记录。 请继续手工病历。/,
      ),
    ).toBeInTheDocument();
  });

  it("shows offline degradation alert when service is in manual workflow mode", async () => {
    api.getClinicalScribeCapability.mockResolvedValue({
      state: "UNAVAILABLE_STORAGE",
      mode: "MANUAL_WORKFLOW_ONLY",
      manualDraftAllowed: true,
      material: null,
    });
    render(<ClinicalScribePanel encounterId="encounter-1" />);

    expect(
      await screen.findByText(
        "网络或录音服务暂时不可用，已自动降级为手工模式。医生可手工录入病历，流程不受阻。",
      ),
    ).toBeInTheDocument();
  });

  it("allows the clinician to actively destroy audio once recording is stopped", async () => {
    api.getClinicalScribeCapability.mockResolvedValue({
      state: "READY",
      material,
    });
    api.getClinicalScribeSession.mockResolvedValue({
      ...session,
      status: "STOPPED",
      storageState: "READY",
    });
    api.deleteClinicalScribeAudio.mockResolvedValue({
      ...session,
      status: "STOPPED",
      storageState: "DELETED",
    });
    render(<ClinicalScribePanel encounterId="encounter-1" />);

    const destroyBtn = await screen.findByRole("button", {
      name: "销毁音频",
    });
    expect(destroyBtn).toBeInTheDocument();

    fireEvent.click(destroyBtn);

    await waitFor(() =>
      expect(api.deleteClinicalScribeAudio).toHaveBeenCalledWith({
        encounterId: "encounter-1",
        sessionId: "session-1",
      }),
    );

    expect(
      await screen.findByText("● 录音已停止，音频已彻底销毁"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("录音容器已彻底销毁，不可恢复。"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "销毁音频" }),
    ).not.toBeInTheDocument();
  });
});
