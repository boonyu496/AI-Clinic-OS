import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RemoteClinicalScribeCard } from "./RemoteClinicalScribeCard";

const api = vi.hoisted(() => ({
  getClinicalScribeCapability: vi.fn(),
  getClinicalScribeCaptureRun: vi.fn(),
  getClinicalScribeNoteDraft: vi.fn(),
  getClinicalScribeSessionState: vi.fn(),
  getCurrentClinicalScribeCaptureDevice: vi.fn(),
  setActiveClinicalScribeEncounter: vi.fn(),
  startClinicalScribeSession: vi.fn(),
  transitionClinicalScribeSession: vi.fn(),
  finalizeClinicalScribeCapture: vi.fn(),
}));

vi.mock("./api/clinic-api", () => api);

const material = {
  version: "consent-v1",
  displayText: "已告知录音用途、暂停停止方式和拒绝不影响就诊。",
  contentSha256: "a".repeat(64),
  syntheticTestOnly: true,
};
const device = {
  id: "00000000-0000-4000-8000-000000000001",
  state: "READY" as const,
  lastHeartbeatAt: new Date().toISOString(),
};
const session = {
  id: "00000000-0000-4000-8000-000000000002",
  encounterId: "encounter-1",
  status: "STOPPED" as const,
  storageState: "DELETED" as const,
  version: 2,
  startedAt: "2026-09-16T00:00:00.000Z",
  updatedAt: "2026-09-16T00:01:00.000Z",
  stoppedAt: "2026-09-16T00:01:00.000Z",
  expiresAt: "2026-09-17T00:00:00.000Z",
  consent: {
    materialVersion: material.version,
    subject: "PATIENT" as const,
    method: "VERBAL" as const,
    confirmedAt: "2026-09-16T00:00:00.000Z",
  },
};

beforeEach(() => {
  api.getClinicalScribeCapability.mockResolvedValue({
    state: "READY",
    material,
  });
  api.getCurrentClinicalScribeCaptureDevice.mockResolvedValue(device);
  api.setActiveClinicalScribeEncounter.mockResolvedValue(device);
  api.getClinicalScribeSessionState.mockResolvedValue({
    session: null,
    capture: null,
  });
  api.getClinicalScribeCaptureRun.mockResolvedValue(null);
  api.getClinicalScribeNoteDraft.mockResolvedValue(null);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("RemoteClinicalScribeCard (regression lock: start/stop/session-scoped draft)", () => {
  it("requires patient verification and versioned consent before starting the ready phone", async () => {
    api.startClinicalScribeSession.mockResolvedValue({
      ...session,
      status: "RECORDING",
      version: 1,
    });
    render(
      <RemoteClinicalScribeCard
        encounterId="encounter-1"
        onConfirmAdopt={vi.fn()}
        patientCheckLabel="患者甲 · M001"
      />,
    );

    const start = await screen.findByRole("button", { name: "开始问诊录音" });
    expect(start).toBeDisabled();
    fireEvent.click(screen.getByLabelText("已核对当前患者（患者甲 · M001）"));
    fireEvent.click(screen.getByLabelText("已完成告知并取得本次明确同意"));
    expect(start).toBeEnabled();
    fireEvent.click(start);

    await waitFor(() =>
      expect(api.startClinicalScribeSession).toHaveBeenCalledTimes(1),
    );
    expect(api.startClinicalScribeSession.mock.calls[0]?.[0]).toMatchObject({
      encounterId: "encounter-1",
      captureDeviceId: device.id,
      consent: {
        materialVersion: material.version,
        materialContentSha256: material.contentSha256,
        explicitlyConfirmed: true,
      },
    });
  });

  it("shows only allowed draft fields with provenance and adopts into the manual draft callback", async () => {
    const capture = {
      sessionId: session.id,
      encounterId: "encounter-1",
      deviceId: device.id,
      state: "DRAFT_READY" as const,
      activeRecordingMs: 60_000,
      lastHeartbeatAt: new Date().toISOString(),
      commandVersion: 2,
      acknowledgedCommandVersion: 2,
      commandIssuedAt: new Date().toISOString(),
    };
    api.getClinicalScribeSessionState.mockResolvedValue({ session, capture });
    api.getClinicalScribeCaptureRun.mockResolvedValue(capture);
    api.getClinicalScribeNoteDraft.mockResolvedValue({
      id: "draft-1",
      sessionId: session.id,
      encounterId: "encounter-1",
      formalState: "DRAFT_AI_GENERATED",
      draftOnly: true,
      version: 1,
      createdAt: "2026-09-16T00:02:00.000Z",
      fields: [
        {
          field: "CHIEF_COMPLAINT",
          text: "合成主诉",
          sourceSpanIds: ["span-1"],
          uncertaintyPreserved: true,
        },
      ],
    });
    const onAdopt = vi.fn();
    render(
      <RemoteClinicalScribeCard
        encounterId="encounter-1"
        onConfirmAdopt={onAdopt}
        patientCheckLabel="患者甲"
      />,
    );

    expect(
      await screen.findByText("· 主诉：合成主诉", {}, { timeout: 2_500 }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/来源片段 span-1 · 已保留不确定性/u),
    ).toBeInTheDocument();
    expect(screen.queryByText(/· 拟诊：/u)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "✓ 采纳至病历草稿" }));
    expect(onAdopt).toHaveBeenCalledWith({
      sourceSessionId: session.id,
      subjective: "合成主诉",
    });
  });

  it("shows the phone as standing by once the server reports READY", async () => {
    render(
      <RemoteClinicalScribeCard
        encounterId="encounter-1"
        onConfirmAdopt={vi.fn()}
        patientCheckLabel="患者甲 · M001"
      />,
    );
    expect(await screen.findByText("手机待命中")).toBeInTheDocument();
    expect(screen.queryByText("手机未连接")).not.toBeInTheDocument();
  });

  it("binds the open encounter after the phone comes online", async () => {
    api.getCurrentClinicalScribeCaptureDevice
      .mockResolvedValueOnce(null)
      .mockResolvedValue(device);
    api.setActiveClinicalScribeEncounter.mockResolvedValue({
      ...device,
      activeEncounterId: "encounter-1",
      activePatientLabel: "患者甲 · M001",
    });
    render(
      <RemoteClinicalScribeCard
        encounterId="encounter-1"
        onConfirmAdopt={vi.fn()}
        patientCheckLabel="患者甲 · M001"
      />,
    );
    expect(await screen.findByText("手机未连接")).toBeInTheDocument();
    await waitFor(
      () =>
        expect(api.setActiveClinicalScribeEncounter).toHaveBeenCalledWith({
          encounterId: "encounter-1",
          patientLabel: "患者甲 · M001",
        }),
      { timeout: 2_500 },
    );
    expect(await screen.findByText("手机待命中")).toBeInTheDocument();
  });

  it("keeps the live phone connected when the doctor switches patients", async () => {
    const { rerender } = render(
      <RemoteClinicalScribeCard
        encounterId="encounter-1"
        onConfirmAdopt={vi.fn()}
        patientCheckLabel="患者甲 · M001"
      />,
    );
    expect(await screen.findByText("手机待命中")).toBeInTheDocument();
    rerender(
      <RemoteClinicalScribeCard
        encounterId="encounter-2"
        onConfirmAdopt={vi.fn()}
        patientCheckLabel="患者乙 · M002"
      />,
    );
    expect(screen.getByText("手机待命中")).toBeInTheDocument();
    expect(screen.queryByText("手机未连接")).not.toBeInTheDocument();
    await waitFor(() =>
      expect(api.setActiveClinicalScribeEncounter).toHaveBeenCalledWith({
        encounterId: "encounter-2",
        patientLabel: "患者乙 · M002",
      }),
    );
  });

  it("treats a leftover interrupted capture as standby when the phone is live", async () => {
    const interrupted = {
      sessionId: session.id,
      encounterId: "encounter-1",
      deviceId: device.id,
      state: "INTERRUPTED" as const,
      activeRecordingMs: 12_000,
      lastHeartbeatAt: new Date().toISOString(),
      commandVersion: 1,
      acknowledgedCommandVersion: 1,
      commandIssuedAt: new Date().toISOString(),
      failureCode: "CAPTURE_COMMAND_TIMEOUT" as const,
    };
    api.getClinicalScribeSessionState.mockResolvedValue({
      session: { ...session, status: "STOPPED" },
      capture: interrupted,
    });
    api.getClinicalScribeCaptureRun.mockResolvedValue(interrupted);
    render(
      <RemoteClinicalScribeCard
        encounterId="encounter-1"
        onConfirmAdopt={vi.fn()}
        patientCheckLabel="患者甲 · M001"
      />,
    );
    expect(await screen.findByText("手机待命中")).toBeInTheDocument();
    expect(screen.queryByText("采音已中断")).not.toBeInTheDocument();
    const start = screen.getByRole("button", { name: "开始问诊录音" });
    fireEvent.click(screen.getByLabelText("已核对当前患者（患者甲 · M001）"));
    fireEvent.click(screen.getByLabelText("已完成告知并取得本次明确同意"));
    expect(start).toBeEnabled();
  });

  it("keeps processing chrome after STOP while the capture run is still uploading", async () => {
    const uploading = {
      sessionId: session.id,
      encounterId: "encounter-1",
      deviceId: device.id,
      state: "UPLOADING" as const,
      activeRecordingMs: 8_000,
      lastHeartbeatAt: new Date().toISOString(),
      commandVersion: 2,
      acknowledgedCommandVersion: 2,
      commandIssuedAt: new Date().toISOString(),
    };
    api.getClinicalScribeSessionState.mockResolvedValue({
      session: { ...session, status: "STOPPED" },
      capture: uploading,
    });
    api.getClinicalScribeCaptureRun.mockResolvedValue(uploading);
    render(
      <RemoteClinicalScribeCard
        encounterId="encounter-1"
        onConfirmAdopt={vi.fn()}
        patientCheckLabel="患者甲 · M001"
      />,
    );
    expect(await screen.findByText("上传尾片")).toBeInTheDocument();
    expect(screen.getByText("⚡ 正在处理中...")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "重试当前处理阶段" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "开始问诊录音" }),
    ).not.toBeInTheDocument();
  });

  it("shows transcription progress instead of the start form after STOP", async () => {
    const transcribing = {
      sessionId: session.id,
      encounterId: "encounter-1",
      deviceId: device.id,
      state: "TRANSCRIBING" as const,
      activeRecordingMs: 8_000,
      lastHeartbeatAt: new Date().toISOString(),
      commandVersion: 2,
      acknowledgedCommandVersion: 2,
      commandIssuedAt: new Date().toISOString(),
    };
    api.getClinicalScribeSessionState.mockResolvedValue({
      session: { ...session, status: "STOPPED" },
      capture: transcribing,
    });
    api.getClinicalScribeCaptureRun.mockResolvedValue(transcribing);
    render(
      <RemoteClinicalScribeCard
        encounterId="encounter-1"
        onConfirmAdopt={vi.fn()}
        patientCheckLabel="患者甲"
      />,
    );
    expect(await screen.findByText("正在转写 (讯飞ASR)")).toBeInTheDocument();
    expect(
      screen.getByText("🔄 讯飞 ASR 正在转写医患语音对话，请稍候..."),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "开始问诊录音" }),
    ).not.toBeInTheDocument();
  });

  it("replaces a leftover session draft when a later capture becomes DRAFT_READY", async () => {
    const firstCapture = {
      sessionId: session.id,
      encounterId: "encounter-1",
      deviceId: device.id,
      state: "DRAFT_READY" as const,
      activeRecordingMs: 60_000,
      lastHeartbeatAt: new Date().toISOString(),
      commandVersion: 2,
      acknowledgedCommandVersion: 2,
      commandIssuedAt: new Date().toISOString(),
    };
    const secondSession = {
      ...session,
      id: "00000000-0000-4000-8000-000000000099",
      status: "STOPPED" as const,
    };
    const secondCapture = {
      ...firstCapture,
      sessionId: secondSession.id,
    };
    api.getClinicalScribeSessionState.mockResolvedValue({
      session,
      capture: firstCapture,
    });
    api.getClinicalScribeCaptureRun.mockImplementation(
      async (_encounterId: string, sessionId: string) =>
        sessionId === secondSession.id ? secondCapture : firstCapture,
    );
    api.getClinicalScribeNoteDraft.mockImplementation(
      async (_encounterId: string, sessionId: string) => ({
        id: `draft-${sessionId}`,
        sessionId,
        encounterId: "encounter-1",
        formalState: "DRAFT_AI_GENERATED" as const,
        draftOnly: true as const,
        version: 1,
        createdAt: "2026-09-16T00:02:00.000Z",
        fields: [
          {
            field: "CHIEF_COMPLAINT",
            text:
              sessionId === session.id ? "上一诊主诉" : "本次问诊主诉",
            sourceSpanIds: ["span-1"],
            uncertaintyPreserved: true,
          },
        ],
      }),
    );
    api.startClinicalScribeSession.mockResolvedValue({
      ...secondSession,
      status: "RECORDING",
      version: 1,
    });

    render(
      <RemoteClinicalScribeCard
        encounterId="encounter-1"
        onConfirmAdopt={vi.fn()}
        patientCheckLabel="患者甲 · M001"
      />,
    );
    expect(
      await screen.findByText("· 主诉：上一诊主诉", {}, { timeout: 2_500 }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("已核对当前患者（患者甲 · M001）"));
    fireEvent.click(screen.getByLabelText("已完成告知并取得本次明确同意"));
    fireEvent.click(screen.getByRole("button", { name: "开始问诊录音" }));

    expect(
      await screen.findByText("· 主诉：本次问诊主诉", {}, { timeout: 2_500 }),
    ).toBeInTheDocument();
    expect(screen.queryByText("· 主诉：上一诊主诉")).not.toBeInTheDocument();
    expect(api.getClinicalScribeNoteDraft).toHaveBeenCalledWith(
      "encounter-1",
      secondSession.id,
    );
  });
});
