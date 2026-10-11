import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { RemoteClinicalScribeCard } from "./RemoteClinicalScribeCard";
const api = vi.hoisted(() => ({
  getClinicalScribeCapability: vi.fn(),
  getClinicalScribeCaptureRun: vi.fn(),
  getClinicalScribeNoteDraft: vi.fn(),
  getClinicalScribeTranscript: vi.fn(),
  getClinicalScribeSessionState: vi.fn(),
  getClinicalScribeSessionHistory: vi.fn(),
  getCurrentClinicalScribeCaptureDevice: vi.fn(),
  startClinicalScribeSession: vi.fn(),
  transitionClinicalScribeSession: vi.fn(),
  finalizeClinicalScribeCapture: vi.fn(),
  setActiveClinicalScribeEncounter: vi.fn(),
  maskPatientLabel: vi.fn((v: string) => v),
}));
vi.mock("./api/clinic-api", () => api);
const material = {
  version: "synthetic-v1",
  displayText: "SYNTHETIC_TEST_ONLY",
  contentSha256: "a".repeat(64),
  syntheticTestOnly: true,
};
const session = {
  id: "00000000-0000-4000-8000-000000000002",
  encounterId: "synthetic-e",
  status: "STOPPED",
  storageState: "DELETED",
  version: 2,
  startedAt: "2026-09-21T00:00:00.000Z",
  updatedAt: "2026-09-21T00:01:00.000Z",
  stoppedAt: "2026-09-21T00:01:00.000Z",
  expiresAt: "2026-09-22T00:00:00.000Z",
  consent: {
    materialVersion: material.version,
    subject: "PATIENT",
    method: "VERBAL",
    confirmedAt: "2026-09-21T00:00:00.000Z",
  },
};
const capture = {
  sessionId: session.id,
  encounterId: session.encounterId,
  deviceId: "00000000-0000-4000-8000-000000000001",
  state: "DRAFT_READY",
  commandVersion: 2,
  acknowledgedCommandVersion: 2,
  activeRecordingMs: 12000,
};
beforeEach(() => {
  vi.resetAllMocks();
  api.getClinicalScribeCapability.mockResolvedValue({
    state: "READY",
    material,
  });
  api.getClinicalScribeSessionState.mockResolvedValue({ session, capture });
  api.getClinicalScribeSessionHistory.mockResolvedValue([session]);
  api.getClinicalScribeCaptureRun.mockResolvedValue(capture);
  api.getClinicalScribeNoteDraft.mockResolvedValue(null);
  api.getClinicalScribeTranscript.mockResolvedValue(null);
  api.getCurrentClinicalScribeCaptureDevice.mockResolvedValue({
    id: capture.deviceId,
    state: "READY",
    microphoneReady: false,
    lastHeartbeatAt: new Date().toISOString(),
  });
});
afterEach(cleanup);
it("shows legacy empty extraction honestly and permits only explicit transcript reading", async () => {
  api.getClinicalScribeNoteDraft.mockResolvedValue({
    id: "empty-draft",
    sessionId: session.id,
    encounterId: session.encounterId,
    formalState: "DRAFT_AI_GENERATED",
    draftOnly: true,
    version: 1,
    createdAt: session.updatedAt,
    fields: [],
  });
  api.getCurrentClinicalScribeCaptureDevice.mockResolvedValue({
    id: capture.deviceId,
    state: "READY",
    microphoneReady: true,
    lastHeartbeatAt: new Date().toISOString(),
  });
  api.getClinicalScribeTranscript.mockResolvedValue({
    id: "transcript-2",
    sessionId: session.id,
    encounterId: session.encounterId,
    version: 1,
    language: "zh-CN",
    spans: [
      {
        id: "source-2",
        startMs: 0,
        endMs: 1000,
        originalText: "第二段合成原文",
        revisedText: "第二段合成原文",
        speaker: "UNKNOWN",
        speakerLabeledByClinician: false,
        asrConfidence: 0.6,
        uncertainty: "AMBIGUOUS",
        reviewStatus: "UNREVIEWED",
      },
    ],
  });
  mount();
  await screen.findByText("未提炼到可用内容");
  expect(screen.queryByText("提炼草稿就绪")).toBeNull();
  expect(
    screen.getByRole("button", { name: "✓ 采纳至病历草稿" }),
  ).toBeDisabled();
  expect(api.getClinicalScribeTranscript).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "查看本段转写原文" }));
  await screen.findByText("第二段合成原文");
  expect(api.getClinicalScribeTranscript).toHaveBeenCalledWith(
    session.encounterId,
    session.id,
  );
  expect(api.finalizeClinicalScribeCapture).not.toHaveBeenCalled();
});
it("withdrawal removes original text and blocks a late read", async () => {
  let resolve!: (value: unknown) => void;
  api.getClinicalScribeTranscript.mockReturnValue(
    new Promise((done) => {
      resolve = done;
    }),
  );
  mount();
  fireEvent.click(
    await screen.findByRole("button", { name: "查看本段转写原文" }),
  );
  api.getClinicalScribeSessionState.mockResolvedValue({
    session: { ...session, status: "CONSENT_WITHDRAWN" },
    capture: { ...capture, state: "CONSENT_WITHDRAWN" },
  });
  api.getClinicalScribeCaptureRun.mockResolvedValue({
    ...capture,
    state: "CONSENT_WITHDRAWN",
  });
  await waitFor(
    () =>
      expect(
        screen.queryByRole("button", { name: "查看本段转写原文" }),
      ).toBeNull(),
    { timeout: 4500 },
  );
  resolve({
    id: "late",
    sessionId: session.id,
    encounterId: session.encounterId,
    spans: [{ id: "span-1", originalText: "撤回后不可显示" }],
  });
  await waitFor(() => expect(screen.queryByText("撤回后不可显示")).toBeNull());
});
function mount() {
  render(
    <RemoteClinicalScribeCard
      encounterId="synthetic-e"
      patientCheckLabel="SYNTHETIC_TEST_ONLY"
      onConfirmAdopt={() => ({
        outcome: "BLOCKED",
        message: "synthetic confirmed record",
      })}
    />,
  );
}
describe("field state replay against exact deployed component; no cloud writes", () => {
  it("RED: microphone-unready must be explained even when last draft is ready", async () => {
    mount();
    await screen.findByRole("button", { name: "续问诊录音" });
    expect(screen.queryByText("手机在线 · 请启用麦克风")).not.toBeNull();
  });
  it("RED: expired heartbeat with durable READY must expose a reconnect QR", async () => {
    api.getCurrentClinicalScribeCaptureDevice.mockResolvedValue({
      id: capture.deviceId,
      state: "READY",
      microphoneReady: false,
      lastHeartbeatAt: new Date(Date.now() - 20000).toISOString(),
    });
    mount();
    await screen.findByText("手机离线");
    expect(
      screen.queryByRole("button", { name: "📱 扫码连接手机麦克风" }),
    ).not.toBeNull();
  });
  it("OBSERVED: opening an encounter with an old stopped recording is labelled continuation", async () => {
    mount();
    expect(
      await screen.findByRole("button", { name: "续问诊录音" }),
    ).toBeDisabled();
    expect(screen.queryByRole("button", { name: "开始问诊录音" })).toBeNull();
  });
});

it("offers an explicit new encounter entry without starting another recording automatically", async () => {
  const onOpenNewEncounter = vi.fn();
  render(
    <RemoteClinicalScribeCard
      encounterId="synthetic-e"
      patientCheckLabel="受控患者"
      encounterStartedAt="2026-09-21T00:00:00Z"
      onOpenNewEncounter={onOpenNewEncounter}
      onConfirmAdopt={vi.fn()}
    />,
  );
  const newVisit = await screen.findByRole("button", {
    name: "本次是新就诊：重新接诊",
  });
  expect(screen.getByText(/当前接诊开始于/)).toHaveTextContent("2026/9/21");
  fireEvent.click(newVisit);
  expect(onOpenNewEncounter).toHaveBeenCalledTimes(1);
  expect(api.startClinicalScribeSession).not.toHaveBeenCalled();
});

it("clears the previous encounter and opens a fresh encounter as a first recording", async () => {
  const view = render(
    <RemoteClinicalScribeCard
      encounterId="synthetic-e"
      patientCheckLabel="患者甲"
      onConfirmAdopt={vi.fn()}
    />,
  );
  await screen.findByRole("button", { name: "续问诊录音" });
  api.getClinicalScribeSessionState.mockResolvedValue({
    session: null,
    capture: null,
  });
  api.getClinicalScribeSessionHistory.mockResolvedValue([]);
  api.getClinicalScribeCaptureRun.mockResolvedValue(null);
  view.rerender(
    <RemoteClinicalScribeCard
      encounterId="fresh-e"
      patientCheckLabel="患者乙"
      onConfirmAdopt={vi.fn()}
    />,
  );
  await screen.findByRole("button", { name: "开始问诊录音" });
  expect(screen.queryByRole("button", { name: "续问诊录音" })).toBeNull();
  expect(screen.getByLabelText(/已核对当前患者/)).not.toBeChecked();
  expect(
    screen.getByLabelText("已完成告知并取得本次明确同意"),
  ).not.toBeChecked();
});

it("blocks adoption before invoking the editor when the current record is confirmed", async () => {
  api.getClinicalScribeNoteDraft.mockResolvedValue({
    id: "draft-synthetic",
    sessionId: session.id,
    encounterId: session.encounterId,
    formalState: "DRAFT_AI_GENERATED",
    draftOnly: true,
    version: 1,
    createdAt: session.updatedAt,
    fields: [
      {
        field: "CHIEF_COMPLAINT",
        text: "受控提炼",
        sourceSpanIds: [],
        uncertaintyPreserved: true,
      },
    ],
  });
  const adopt = vi.fn();
  render(
    <RemoteClinicalScribeCard
      encounterId="synthetic-e"
      patientCheckLabel="受控患者"
      adoptionBlockReason="已确认病历不能回填"
      onConfirmAdopt={adopt}
    />,
  );
  const button = await screen.findByRole("button", {
    name: "✓ 采纳至病历草稿",
  });
  await waitFor(() => expect(button).toBeDisabled());
  fireEvent.click(button);
  expect(adopt).not.toHaveBeenCalled();
  expect(screen.getByText("已确认病历不能回填")).toBeInTheDocument();
});

it("keeps a restored completed segment folded until the physician chooses to review it", async () => {
  api.getClinicalScribeNoteDraft.mockResolvedValue({
    id: "draft-synthetic",
    sessionId: session.id,
    encounterId: session.encounterId,
    formalState: "DRAFT_AI_GENERATED",
    draftOnly: true,
    version: 1,
    createdAt: session.updatedAt,
    fields: [
      {
        field: "CHIEF_COMPLAINT",
        text: "历史提炼受控内容",
        sourceSpanIds: [],
        uncertaintyPreserved: true,
      },
    ],
  });
  render(
    <RemoteClinicalScribeCard
      encounterId="synthetic-e"
      patientCheckLabel="受控患者"
      onConfirmAdopt={vi.fn()}
    />,
  );
  await screen.findByText("· 主诉：历史提炼受控内容", {}, { timeout: 2500 });
  expect(
    screen.getByText(/本段提炼（待医生核对）/).closest("details"),
  ).not.toHaveAttribute("open");
  fireEvent.click(
    await screen.findByRole("button", { name: "核对第 1 段提炼" }),
  );
  await waitFor(() =>
    expect(
      screen.getByText(/本段提炼（待医生核对）/).closest("details"),
    ).toHaveAttribute("open"),
  );
});

it("offers explicit extraction retry and a fresh consent-checked segment after empty output", async () => {
  const failed = {
    ...capture,
    state: "FAILED",
    failureCode: "CAPTURE_DRAFT_EMPTY",
  };
  api.getClinicalScribeCaptureRun.mockResolvedValue(failed);
  api.getClinicalScribeSessionState.mockResolvedValue({
    session,
    capture: failed,
  });
  api.getCurrentClinicalScribeCaptureDevice.mockResolvedValue({
    id: capture.deviceId,
    state: "READY",
    microphoneReady: true,
    activeEncounterId: session.encounterId,
    lastHeartbeatAt: new Date().toISOString(),
  });
  api.finalizeClinicalScribeCapture.mockResolvedValue(failed);
  mount();
  await screen.findByText("提炼未完成 · 可核对转写或重试");
  expect(api.finalizeClinicalScribeCapture).not.toHaveBeenCalled();
  const retry = screen.getByRole("button", { name: "重试当前处理阶段" });
  fireEvent.click(retry);
  await waitFor(() =>
    expect(api.finalizeClinicalScribeCapture).toHaveBeenCalledWith({
      encounterId: session.encounterId,
      sessionId: session.id,
      deviceId: capture.deviceId,
    }),
  );
  expect(
    screen.getByRole("button", { name: "查看本段转写原文" }),
  ).toBeEnabled();
  const checks = screen.getAllByRole("checkbox");
  checks.forEach((box) => fireEvent.click(box));
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: /开始问诊录音|续问诊录音/ }),
    ).toBeEnabled(),
  );
});
