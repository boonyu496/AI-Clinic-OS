import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RemoteClinicalScribeCard } from "./RemoteClinicalScribeCard";
import jsQR from "jsqr";

const api = vi.hoisted(() => ({
  getClinicalScribeCapability: vi.fn(),
  getClinicalScribeCaptureRun: vi.fn(),
  getClinicalScribeNoteDraft: vi.fn(),
  getClinicalScribeSessionState: vi.fn(),
  getClinicalScribeSessionHistory: vi.fn(),
  getCurrentClinicalScribeCaptureDevice: vi.fn(),
  startClinicalScribeSession: vi.fn(),
  transitionClinicalScribeSession: vi.fn(),
  finalizeClinicalScribeCapture: vi.fn(),
  setActiveClinicalScribeEncounter: vi.fn(),
  maskPatientLabel: vi.fn((label: string) => {
    const parts = label.split(/(\s*·\s*|\s+)/);
    const name = parts[0] ?? "";
    const masked =
      name.length <= 2
        ? name.charAt(0) + "*"
        : name.charAt(0) +
          "*".repeat(name.length - 2) +
          name.charAt(name.length - 1);
    parts[0] = masked;
    return parts.join("");
  }),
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
  microphoneReady: true,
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
  vi.resetAllMocks();
  api.getClinicalScribeSessionHistory.mockResolvedValue([]);
  device.lastHeartbeatAt = new Date().toISOString();
  api.getClinicalScribeCapability.mockResolvedValue({
    state: "READY",
    material,
  });
  api.getCurrentClinicalScribeCaptureDevice.mockResolvedValue(device);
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

describe("RemoteClinicalScribeCard", () => {
  it("decodes the QR actually rendered by the connection dialog to this site's exact capture URL", async () => {
    api.getCurrentClinicalScribeCaptureDevice.mockResolvedValue(null);
    render(
      <RemoteClinicalScribeCard
        encounterId="encounter-1"
        onConfirmAdopt={vi.fn()}
        patientCheckLabel="合成患者"
      />,
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "📱 扫码连接手机麦克风" }),
    );
    const dialog = screen.getByRole("dialog");
    const svg = dialog.querySelector("svg")!;
    const size = Number(svg.getAttribute("width"));
    const pixels = new Uint8ClampedArray(size * size * 4).fill(255);
    for (const rect of svg.querySelectorAll('rect[fill="#061D22"]')) {
      const x = Number(rect.getAttribute("x")),
        y = Number(rect.getAttribute("y")),
        w = Number(rect.getAttribute("width")),
        h = Number(rect.getAttribute("height"));
      for (let row = Math.ceil(y); row < y + h && row < size; row++)
        for (let col = Math.ceil(x); col < x + w && col < size; col++) {
          const i = (row * size + col) * 4;
          pixels[i] = 6;
          pixels[i + 1] = 29;
          pixels[i + 2] = 34;
        }
    }
    const expected = `${window.location.origin}/scribe-capture`;
    expect(jsQR(pixels, size, size)?.data).toBe(expected);
    expect(screen.getByText(expected)).toBeInTheDocument();
    expect(api.startClinicalScribeSession).not.toHaveBeenCalled();
  });
  const interrupted = {
    sessionId: session.id,
    encounterId: "encounter-1",
    deviceId: device.id,
    state: "INTERRUPTED",
    failureCode: "CAPTURE_COMMAND_TIMEOUT",
    commandVersion: 2,
    acknowledgedCommandVersion: 1,
    activeRecordingMs: 1000,
  };
  const boundPhone = () => ({
    ...device,
    state: "BUSY",
    activeEncounterId: "encounter-1",
    bindingVersion: 1,
  });

  it.each(["offline", "other-patient", "other-session", "withdrawn"])(
    "refuses timeout recovery after %s preflight changes",
    async (change) => {
      const current = { ...session, status: "PAUSED" };
      api.getCurrentClinicalScribeCaptureDevice.mockResolvedValue(boundPhone());
      api.getClinicalScribeSessionState.mockResolvedValue({
        session: current,
        capture: interrupted,
      });
      api.getClinicalScribeCaptureRun.mockResolvedValue(interrupted);
      render(
        <RemoteClinicalScribeCard
          encounterId="encounter-1"
          onConfirmAdopt={vi.fn()}
          patientCheckLabel="合成患者"
        />,
      );
      await screen.findByText(/手机未在 10 秒内确认采音指令/u);
      if (change === "offline")
        api.getCurrentClinicalScribeCaptureDevice.mockResolvedValue({
          ...boundPhone(),
          lastHeartbeatAt: "2000-01-01T00:00:00Z",
        });
      if (change === "other-patient")
        api.getCurrentClinicalScribeCaptureDevice.mockResolvedValue({
          ...boundPhone(),
          activeEncounterId: "encounter-2",
        });
      if (change === "other-session")
        api.getClinicalScribeSessionState.mockResolvedValue({
          session: { ...current, id: "another-session" },
          capture: interrupted,
        });
      if (change === "withdrawn")
        api.getClinicalScribeSessionState.mockResolvedValue({
          session: { ...current, status: "CONSENT_WITHDRAWN" },
          capture: interrupted,
        });
      fireEvent.click(
        screen.getByLabelText("已核对当前患者，手机已打开采音页并保持前台"),
      );
      fireEvent.click(screen.getByRole("button", { name: "重新下达继续指令" }));
      await screen.findByText(
        change === "offline" || change === "other-patient"
          ? /手机尚未连接当前患者/u
          : change === "withdrawn"
            ? /本次录音已结束或同意已撤回/u
            : /录音状态已变化/u,
      );
      expect(api.transitionClinicalScribeSession).not.toHaveBeenCalled();
      expect(api.finalizeClinicalScribeCapture).not.toHaveBeenCalled();
    },
  );

  it("ignores an old timeout preflight after the workspace changes encounter", async () => {
    const current = { ...session, status: "PAUSED" };
    api.getCurrentClinicalScribeCaptureDevice.mockResolvedValue(boundPhone());
    api.getClinicalScribeSessionState.mockResolvedValue({
      session: current,
      capture: interrupted,
    });
    api.getClinicalScribeCaptureRun.mockResolvedValue(interrupted);
    const view = render(
      <RemoteClinicalScribeCard
        encounterId="encounter-1"
        onConfirmAdopt={vi.fn()}
        patientCheckLabel="合成患者"
      />,
    );
    await screen.findByText(/手机未在 10 秒内确认采音指令/u);
    let resolve!: (value: unknown) => void;
    api.getClinicalScribeSessionState.mockReturnValueOnce(
      new Promise((r) => {
        resolve = r;
      }),
    );
    fireEvent.click(
      screen.getByLabelText("已核对当前患者，手机已打开采音页并保持前台"),
    );
    fireEvent.click(screen.getByRole("button", { name: "重新下达继续指令" }));
    api.getClinicalScribeSessionState.mockResolvedValue({
      session: null,
      capture: null,
    });
    api.getClinicalScribeCaptureRun.mockResolvedValue(null);
    view.rerender(
      <RemoteClinicalScribeCard
        encounterId="encounter-2"
        onConfirmAdopt={vi.fn()}
        patientCheckLabel="合成患者乙"
      />,
    );
    await act(async () => {
      resolve({ session: current, capture: interrupted });
    });
    expect(api.transitionClinicalScribeSession).not.toHaveBeenCalled();
    expect(
      screen.queryByText(/手机未在 10 秒内确认采音指令/u),
    ).not.toBeInTheDocument();
  });

  async function showAdoptedDraft() {
    const capture = {
      sessionId: session.id,
      encounterId: "encounter-1",
      deviceId: device.id,
      state: "DRAFT_READY",
      activeRecordingMs: 1000,
    };
    api.getClinicalScribeSessionState.mockResolvedValue({ session, capture });
    api.getClinicalScribeCaptureRun.mockResolvedValue(capture);
    api.getClinicalScribeNoteDraft.mockResolvedValue({
      id: "old-draft",
      sessionId: session.id,
      encounterId: "encounter-1",
      version: 1,
      fields: [
        {
          field: "CHIEF_COMPLAINT",
          text: "上一轮合成提要",
          sourceSpanIds: [],
          uncertaintyPreserved: false,
        },
      ],
    });
    const onAdopt = vi.fn(() => ({ outcome: "APPLIED" as const }));
    render(
      <RemoteClinicalScribeCard
        encounterId="encounter-1"
        onConfirmAdopt={onAdopt}
        patientCheckLabel="合成患者"
      />,
    );
    await screen.findByText("· 主诉：上一轮合成提要");
    fireEvent.click(screen.getByRole("button", { name: "✓ 采纳至病历草稿" }));
    expect(
      screen.getByRole("button", { name: "✓ 已采纳至未确认病历草稿" }),
    ).toBeDisabled();
    return onAdopt;
  }

  it("clears the previous adoption and loads an empty draft for a new session in the same encounter", async () => {
    const onAdopt = await showAdoptedDraft();
    const next = { ...session, id: "new-session", status: "RECORDING" };
    const capture = {
      sessionId: next.id,
      encounterId: "encounter-1",
      deviceId: device.id,
      state: "DRAFT_READY",
      activeRecordingMs: 1000,
    };
    api.startClinicalScribeSession.mockResolvedValue(next);
    api.getClinicalScribeCaptureRun.mockResolvedValue(capture);
    api.getClinicalScribeNoteDraft.mockResolvedValue({
      id: "empty-draft",
      sessionId: next.id,
      encounterId: "encounter-1",
      version: 1,
      fields: [],
    });
    fireEvent.click(screen.getByLabelText("已核对当前患者（合成患者）"));
    fireEvent.click(screen.getByLabelText("已完成告知并取得本次明确同意"));
    fireEvent.click(screen.getByRole("button", { name: "续问诊录音" }));
    await screen.findByText("未提取到可采纳的病历内容，请手动输入或补充录音。");
    expect(
      screen.queryByRole("button", { name: "✓ 已采纳至未确认病历草稿" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "✓ 追加到病历草稿" }),
    ).toBeDisabled();
    expect(screen.queryByText(/上一轮合成提要/u)).not.toBeInTheDocument();
    expect(onAdopt).toHaveBeenCalledTimes(1);
  });

  it("clears adopted facts after withdrawing consent", async () => {
    await showAdoptedDraft();
    api.transitionClinicalScribeSession.mockResolvedValue({
      ...session,
      status: "CONSENT_WITHDRAWN",
      version: 3,
    });
    api.getClinicalScribeCaptureRun.mockResolvedValue({
      sessionId: session.id,
      encounterId: "encounter-1",
      deviceId: device.id,
      state: "CONSENT_WITHDRAWN",
    });
    // A stopped session has no control panel. Use the still-valid new-session flow to reach withdrawal.
    api.startClinicalScribeSession.mockResolvedValue({
      ...session,
      status: "RECORDING",
      version: 3,
    });
    api.getClinicalScribeCaptureRun.mockResolvedValue({
      sessionId: session.id,
      encounterId: "encounter-1",
      deviceId: device.id,
      state: "RECORDING",
    });
    fireEvent.click(screen.getByLabelText("已核对当前患者（合成患者）"));
    fireEvent.click(screen.getByLabelText("已完成告知并取得本次明确同意"));
    fireEvent.click(screen.getByRole("button", { name: "续问诊录音" }));
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    fireEvent.click(await screen.findByRole("button", { name: "撤回同意" }));
    await waitFor(() =>
      expect(api.transitionClinicalScribeSession).toHaveBeenCalled(),
    );
    expect(
      screen.queryByRole("button", { name: "✓ 已采纳至未确认病历草稿" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/上一轮合成提要/u)).not.toBeInTheDocument();
    expect(
      screen.getByLabelText("已完成告知并取得本次明确同意"),
    ).not.toBeChecked();
    confirm.mockRestore();
  });

  it.each(["PAUSED", "RECORDING"])(
    "guides a timed out %s session through only an explicit valid recovery action",
    async (status) => {
      const current = { ...session, status, storageState: "NOT_REQUESTED" };
      const liveDevice = {
        ...device,
        state: "BUSY",
        activeEncounterId: "encounter-1",
        bindingVersion: 1,
      };
      const capture = {
        sessionId: session.id,
        encounterId: "encounter-1",
        deviceId: device.id,
        state: "INTERRUPTED",
        failureCode: "CAPTURE_COMMAND_TIMEOUT",
        commandVersion: 2,
        acknowledgedCommandVersion: 1,
        activeRecordingMs: 1000,
      };
      api.getCurrentClinicalScribeCaptureDevice.mockResolvedValue(liveDevice);
      api.getClinicalScribeSessionState.mockResolvedValue({
        session: current,
        capture,
      });
      api.getClinicalScribeCaptureRun.mockResolvedValue(capture);
      api.transitionClinicalScribeSession.mockResolvedValue({
        ...current,
        status: status === "PAUSED" ? "RECORDING" : "PAUSED",
        version: 3,
      });
      render(
        <RemoteClinicalScribeCard
          encounterId="encounter-1"
          onConfirmAdopt={vi.fn()}
          patientCheckLabel="合成患者"
        />,
      );
      expect(
        await screen.findByText(/手机未在 10 秒内确认采音指令/u),
      ).toBeInTheDocument();
      expect(screen.getByText(/未使用不完整音频生成提要/u)).toBeInTheDocument();
      const button = screen.getByRole("button", {
        name: status === "PAUSED" ? "重新下达继续指令" : "先同步暂停状态",
      });
      expect(button).toBeDisabled();
      expect(api.transitionClinicalScribeSession).not.toHaveBeenCalled();
      fireEvent.click(
        screen.getByLabelText("已核对当前患者，手机已打开采音页并保持前台"),
      );
      expect(button).toBeEnabled();
      fireEvent.click(button);
      await waitFor(() =>
        expect(api.transitionClinicalScribeSession).toHaveBeenCalledTimes(1),
      );
      expect(
        api.transitionClinicalScribeSession.mock.calls[0]?.[0],
      ).toMatchObject({
        encounterId: "encounter-1",
        sessionId: session.id,
        action: status === "PAUSED" ? "RESUME" : "PAUSE",
        expectedVersion: 2,
      });
      expect(api.finalizeClinicalScribeCapture).not.toHaveBeenCalled();
      expect(
        screen.queryByRole("button", { name: "✓ 已采纳至未确认病历草稿" }),
      ).not.toBeInTheDocument();
    },
  );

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
    const onAdopt = vi.fn(() => ({ outcome: "APPLIED" as const }));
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
    expect(onAdopt).toHaveBeenCalledWith(
      { subjective: "合成主诉" },
      expect.objectContaining({
        mode: "APPEND",
        sourceKey: expect.any(String),
      }),
    );
    expect(
      screen.getByRole("button", { name: "✓ 已采纳至未确认病历草稿" }),
    ).toBeDisabled();
  });

  it.each([
    { fields: [] },
    {
      fields: [
        {
          field: "CHIEF_COMPLAINT",
          text: " \n ",
          sourceSpanIds: [],
          uncertaintyPreserved: false,
        },
      ],
    },
  ])(
    "explains empty extracted content and prevents adoption (%j)",
    async ({ fields }) => {
      api.getClinicalScribeSessionState.mockResolvedValue({
        session,
        capture: null,
      });
      api.getClinicalScribeCaptureRun.mockResolvedValue({
        sessionId: session.id,
        encounterId: "encounter-1",
        state: "DRAFT_READY",
      });
      api.getClinicalScribeNoteDraft.mockResolvedValue({
        id: "draft-empty",
        sessionId: session.id,
        encounterId: "encounter-1",
        formalState: "DRAFT_AI_GENERATED",
        draftOnly: true,
        version: 1,
        createdAt: session.updatedAt,
        fields,
      });
      const onAdopt = vi.fn();
      render(
        <RemoteClinicalScribeCard
          encounterId="encounter-1"
          onConfirmAdopt={onAdopt}
          patientCheckLabel="合成患者"
        />,
      );
      expect(
        await screen.findByText(
          "未提取到可采纳的病历内容，请手动输入或补充录音。",
          {},
          { timeout: 2500 },
        ),
      ).toBeInTheDocument();
      const button = screen.getByRole("button", { name: "✓ 采纳至病历草稿" });
      expect(button).toBeDisabled();
      fireEvent.click(button);
      expect(onAdopt).not.toHaveBeenCalled();
    },
  );

  it("omits unavailable provenance, retains uncertainty and waits for editor acknowledgement", async () => {
    api.getClinicalScribeSessionState.mockResolvedValue({
      session,
      capture: null,
    });
    api.getClinicalScribeCaptureRun.mockResolvedValue({
      sessionId: session.id,
      encounterId: "encounter-1",
      state: "DRAFT_READY",
    });
    api.getClinicalScribeNoteDraft.mockResolvedValue({
      id: "draft-unmapped",
      sessionId: session.id,
      encounterId: "encounter-1",
      formalState: "DRAFT_AI_GENERATED",
      draftOnly: true,
      version: 1,
      createdAt: session.updatedAt,
      fields: [
        {
          field: "CHIEF_COMPLAINT",
          text: "合成提炼",
          sourceSpanIds: [],
          uncertaintyPreserved: true,
        },
      ],
    });
    const onAdopt = vi
      .fn()
      .mockReturnValueOnce({
        outcome: "BLOCKED",
        message: "请等待编辑器恢复。",
      })
      .mockReturnValueOnce({ outcome: "ALREADY_PRESENT" });
    render(
      <RemoteClinicalScribeCard
        encounterId="encounter-1"
        onConfirmAdopt={onAdopt}
        patientCheckLabel="合成患者"
      />,
    );
    expect(
      await screen.findByText("· 主诉：合成提炼", {}, { timeout: 2500 }),
    ).toBeInTheDocument();
    expect(screen.getByText("已保留不确定性")).toBeInTheDocument();
    expect(
      screen.queryByText(/来源片段|未提供|基于整段录音/u),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "✓ 采纳至病历草稿" }));
    expect(screen.getByText(/请等待编辑器恢复。/u)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "✓ 已采纳至未确认病历草稿" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "✓ 采纳至病历草稿" }));
    expect(
      screen.getByRole("button", { name: "✓ 已采纳至未确认病历草稿" }),
    ).toBeDisabled();
    expect(screen.queryByText(/请等待编辑器恢复。/u)).not.toBeInTheDocument();
  });

  it("ignores a late draft from the previous encounter", async () => {
    let resolveDraft!: (value: unknown) => void;
    api.getClinicalScribeSessionState.mockResolvedValue({
      session,
      capture: null,
    });
    api.getClinicalScribeCaptureRun.mockResolvedValue({
      sessionId: session.id,
      encounterId: "encounter-1",
      state: "DRAFT_READY",
    });
    api.getClinicalScribeNoteDraft.mockReturnValue(
      new Promise((resolve) => {
        resolveDraft = resolve;
      }),
    );
    const onAdopt = vi.fn(() => ({ outcome: "APPLIED" as const }));
    const view = render(
      <RemoteClinicalScribeCard
        encounterId="encounter-1"
        onConfirmAdopt={onAdopt}
        patientCheckLabel="合成患者甲"
      />,
    );
    await waitFor(() =>
      expect(api.getClinicalScribeNoteDraft).toHaveBeenCalledTimes(1),
    );
    api.getClinicalScribeSessionState.mockResolvedValue({
      session: null,
      capture: null,
    });
    api.getClinicalScribeCaptureRun.mockResolvedValue(null);
    view.rerender(
      <RemoteClinicalScribeCard
        encounterId="encounter-2"
        onConfirmAdopt={onAdopt}
        patientCheckLabel="合成患者乙"
      />,
    );
    await waitFor(() =>
      expect(api.getClinicalScribeSessionState).toHaveBeenCalledWith(
        "encounter-2",
      ),
    );
    await act(async () => {
      resolveDraft({
        id: "late-draft",
        sessionId: session.id,
        encounterId: "encounter-1",
        fields: [
          {
            field: "CHIEF_COMPLAINT",
            text: "上一患者合成主诉",
            sourceSpanIds: [],
            uncertaintyPreserved: false,
          },
        ],
      });
    });
    expect(screen.queryByText(/上一患者合成主诉/u)).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "✓ 采纳至病历草稿" }),
    ).toBeDisabled();
    expect(onAdopt).not.toHaveBeenCalled();
  });

  it("synchronizes the open encounter and desensitized patient label to live phone", async () => {
    api.setActiveClinicalScribeEncounter.mockResolvedValue({
      ...device,
      activeEncounterId: "encounter-1",
      activePatientLabel: "张*",
    });
    render(
      <RemoteClinicalScribeCard
        encounterId="encounter-1"
        onConfirmAdopt={vi.fn()}
        patientCheckLabel="张三"
      />,
    );
    expect(await screen.findByText("手机待命")).toBeInTheDocument();
    await waitFor(() =>
      expect(api.setActiveClinicalScribeEncounter).toHaveBeenCalledWith({
        deviceId: device.id,
        expectedBindingVersion: 0,
        encounterId: "encounter-1",
        patientLabel: "张*",
      }),
    );
  });

  it("synchronizes updated desensitized label when doctor switches patient", async () => {
    api.setActiveClinicalScribeEncounter.mockResolvedValue({
      ...device,
      activeEncounterId: "encounter-1",
      activePatientLabel: "张*",
    });
    const { rerender } = render(
      <RemoteClinicalScribeCard
        encounterId="encounter-1"
        onConfirmAdopt={vi.fn()}
        patientCheckLabel="张三"
      />,
    );
    expect(await screen.findByText("手机待命")).toBeInTheDocument();

    api.setActiveClinicalScribeEncounter.mockResolvedValue({
      ...device,
      activeEncounterId: "encounter-2",
      activePatientLabel: "李*明 · 男 38岁",
    });
    rerender(
      <RemoteClinicalScribeCard
        encounterId="encounter-2"
        onConfirmAdopt={vi.fn()}
        patientCheckLabel="李小明 · 男 38岁"
      />,
    );
    await waitFor(() =>
      expect(api.setActiveClinicalScribeEncounter).toHaveBeenCalledWith({
        deviceId: device.id,
        expectedBindingVersion: 0,
        encounterId: "encounter-2",
        patientLabel: "李*明 · 男 38岁",
      }),
    );
  });
});

describe("ACI0358 PC presence recovery", () => {
  it("retires the matching timed-out session after a fresh phone recovers", async () => {
    const open = { ...session, status: "RECORDING" as const, version: 1 };
    const run = {
      sessionId: session.id,
      encounterId: "encounter-1",
      deviceId: device.id,
      state: "INTERRUPTED",
      failureCode: "CAPTURE_COMMAND_TIMEOUT",
      commandVersion: 1,
      acknowledgedCommandVersion: 0,
      activeRecordingMs: 0,
    };
    api.getCurrentClinicalScribeCaptureDevice.mockResolvedValue({
      ...device,
      state: "BUSY",
      bindingVersion: 1,
      activeEncounterId: "encounter-1",
      activePatientLabel: "张*",
    });
    api.getClinicalScribeSessionState.mockResolvedValue({
      session: open,
      capture: run,
    });
    api.getClinicalScribeCaptureRun.mockResolvedValue(run);
    render(
      <RemoteClinicalScribeCard
        encounterId="encounter-1"
        patientCheckLabel="张三"
        onConfirmAdopt={vi.fn()}
      />,
    );
    await screen.findByText(/手机未在 10/u);
    api.getCurrentClinicalScribeCaptureDevice.mockResolvedValue({
      ...device,
      lastHeartbeatAt: new Date().toISOString(),
      bindingVersion: 1,
      activeEncounterId: "encounter-1",
      activePatientLabel: "张*",
    });
    const failed = { ...run, state: "FAILED" };
    api.getClinicalScribeSessionState.mockResolvedValue({
      session,
      capture: failed,
    });
    api.getClinicalScribeCaptureRun.mockResolvedValue(failed);
    const button = await screen.findByRole(
      "button",
      { name: "开始问诊录音" },
      { timeout: 2500 },
    );
    fireEvent.click(screen.getByLabelText("已核对当前患者（张三）"));
    fireEvent.click(screen.getByLabelText("已完成告知并取得本次明确同意"));
    expect(button).toBeEnabled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(api.startClinicalScribeSession).not.toHaveBeenCalled();
  });
  it("clears only an old command timeout when fresh READY and closed session converge", async () => {
    api.getCurrentClinicalScribeCaptureDevice.mockResolvedValue({
      ...device,
      bindingVersion: 1,
      activeEncounterId: "encounter-1",
      activePatientLabel: "张*",
    });
    api.startClinicalScribeSession.mockRejectedValueOnce(
      Object.assign(new Error("手机确认超时"), {
        code: "CAPTURE_COMMAND_TIMEOUT",
      }),
    );
    render(
      <RemoteClinicalScribeCard
        encounterId="encounter-1"
        patientCheckLabel="张三"
        onConfirmAdopt={vi.fn()}
      />,
    );
    await screen.findByRole("button", { name: "开始问诊录音" });
    fireEvent.click(screen.getByLabelText("已核对当前患者（张三）"));
    fireEvent.click(screen.getByLabelText("已完成告知并取得本次明确同意"));
    fireEvent.click(screen.getByRole("button", { name: "开始问诊录音" }));
    await screen.findByRole("alert");
    await waitFor(
      () => expect(screen.queryByRole("alert")).not.toBeInTheDocument(),
      { timeout: 2500 },
    );
    expect(screen.getByRole("button", { name: "开始问诊录音" })).toBeEnabled();
  });
  it("keeps audit failures visible despite a healthy phone", async () => {
    api.getCurrentClinicalScribeCaptureDevice.mockResolvedValue({
      ...device,
      bindingVersion: 1,
      activeEncounterId: "encounter-1",
      activePatientLabel: "张*",
    });
    api.startClinicalScribeSession.mockRejectedValueOnce(
      new Error("CLINICAL_SCRIBE_AUDIT_UNAVAILABLE"),
    );
    render(
      <RemoteClinicalScribeCard
        encounterId="encounter-1"
        patientCheckLabel="张三"
        onConfirmAdopt={vi.fn()}
      />,
    );
    await screen.findByRole("button", { name: "开始问诊录音" });
    fireEvent.click(screen.getByLabelText("已核对当前患者（张三）"));
    fireEvent.click(screen.getByLabelText("已完成告知并取得本次明确同意"));
    fireEvent.click(screen.getByRole("button", { name: "开始问诊录音" }));
    await screen.findByRole("alert");
    await waitFor(
      () =>
        expect(
          api.getCurrentClinicalScribeCaptureDevice.mock.calls.length,
        ).toBeGreaterThan(2),
      { timeout: 2500 },
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "CLINICAL_SCRIBE_AUDIT_UNAVAILABLE",
    );
  });
  it("does not enable START for a persisted READY with heartbeat older than ten seconds", async () => {
    api.getCurrentClinicalScribeCaptureDevice.mockResolvedValue({
      ...device,
      lastHeartbeatAt: new Date(Date.now() - 11000).toISOString(),
    });
    render(
      <RemoteClinicalScribeCard
        encounterId="encounter-1"
        patientCheckLabel="张三"
        onConfirmAdopt={vi.fn()}
      />,
    );
    await screen.findByRole("button", { name: "开始问诊录音" });
    fireEvent.click(screen.getByLabelText("已核对当前患者（张三）"));
    fireEvent.click(screen.getByLabelText("已完成告知并取得本次明确同意"));
    expect(screen.getByRole("button", { name: "开始问诊录音" })).toBeDisabled();
  });
});

it("ACI0360 preserves history and permits continuing before adoption", async () => {
  const ready = {
    sessionId: session.id,
    encounterId: "encounter-1",
    deviceId: device.id,
    state: "DRAFT_READY",
    activeRecordingMs: 1000,
  };
  api.getClinicalScribeSessionState.mockResolvedValue({
    session,
    capture: ready,
  });
  api.getClinicalScribeCaptureRun.mockResolvedValue(ready);
  api.getClinicalScribeNoteDraft.mockResolvedValue({
    id: "draft-current",
    sessionId: session.id,
    encounterId: "encounter-1",
    version: 1,
    fields: [
      {
        field: "CHIEF_COMPLAINT",
        text: "补充合成事实",
        sourceSpanIds: ["controlled-span"],
        uncertaintyPreserved: true,
      },
    ],
  });
  const adopt = vi.fn(() => ({ outcome: "APPLIED" as const }));
  api.startClinicalScribeSession.mockResolvedValue({
    ...session,
    id: "continuation-session",
    status: "RECORDING",
    version: 1,
  });
  render(
    <RemoteClinicalScribeCard
      encounterId="encounter-1"
      patientCheckLabel="合成患者"
      onConfirmAdopt={adopt}
    />,
  );
  await screen.findByText("· 主诉：补充合成事实");
  fireEvent.click(screen.getByLabelText("已核对当前患者（合成患者）"));
  fireEvent.click(screen.getByLabelText("已完成告知并取得本次明确同意"));
  expect(screen.getByRole("button", { name: "续问诊录音" })).toBeEnabled();
  expect(api.startClinicalScribeSession).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "✓ 采纳至病历草稿" }));
  expect(adopt).toHaveBeenCalledWith(
    { subjective: "补充合成事实" },
    {
      mode: "APPEND",
      sourceKey: JSON.stringify([
        "encounter-1",
        session.id,
        "draft-current",
        1,
      ]),
    },
  );
  fireEvent.click(
    screen.getByRole("button", { name: "✓ 已采纳至未确认病历草稿" }),
  );
  expect(adopt).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("button", { name: "续问诊录音" })).toBeEnabled();
  api.getClinicalScribeCaptureRun.mockResolvedValue({
    ...ready,
    sessionId: "continuation-session",
    state: "RECORDING",
  });
  fireEvent.click(screen.getByRole("button", { name: "续问诊录音" }));
  await waitFor(() =>
    expect(api.startClinicalScribeSession).toHaveBeenCalledWith(
      expect.objectContaining({
        encounterId: "encounter-1",
        captureDeviceId: device.id,
        consent: expect.objectContaining({
          explicitlyConfirmed: true,
          materialVersion: material.version,
        }),
      }),
    ),
  );
  await waitFor(() =>
    expect(api.getClinicalScribeCaptureRun).toHaveBeenCalledWith(
      "encounter-1",
      "continuation-session",
    ),
  );
  const second = { ...ready, sessionId: "continuation-session" };
  api.getClinicalScribeSessionState.mockResolvedValue({
    session: {
      ...session,
      id: second.sessionId,
      status: "STOPPED",
      version: 2,
    },
    capture: second,
  });
  api.getClinicalScribeCaptureRun.mockResolvedValue(second);
  api.getClinicalScribeNoteDraft.mockResolvedValue({
    id: "draft-second",
    sessionId: second.sessionId,
    encounterId: "encounter-1",
    version: 1,
    fields: [
      {
        field: "CHIEF_COMPLAINT",
        text: "第二段合成事实",
        sourceSpanIds: ["second-span"],
        uncertaintyPreserved: true,
      },
    ],
  });
  await screen.findByText("· 主诉：第二段合成事实", {}, { timeout: 2500 });
  fireEvent.click(screen.getByRole("button", { name: "✓ 追加到病历草稿" }));
  expect(adopt).toHaveBeenLastCalledWith(
    { subjective: "第二段合成事实" },
    {
      mode: "APPEND",
      sourceKey: JSON.stringify([
        "encounter-1",
        second.sessionId,
        "draft-second",
        1,
      ]),
    },
  );
});

it("ACI0360 an online phone without a ready microphone cannot start", async () => {
  api.getCurrentClinicalScribeCaptureDevice.mockResolvedValue({
    ...device,
    microphoneReady: false,
  });
  render(
    <RemoteClinicalScribeCard
      encounterId="encounter-1"
      patientCheckLabel="合成患者"
      onConfirmAdopt={vi.fn()}
    />,
  );
  await screen.findByText("手机在线 · 请启用麦克风");
  fireEvent.click(screen.getByLabelText("已核对当前患者（合成患者）"));
  fireEvent.click(screen.getByLabelText("已完成告知并取得本次明确同意"));
  expect(screen.getByRole("button", { name: "开始问诊录音" })).toBeDisabled();
  expect(api.startClinicalScribeSession).not.toHaveBeenCalled();
});
it("ACI0360 preserves unadopted first extraction while a second segment records and can review it", async () => {
  const ready = {
    sessionId: session.id,
    encounterId: "encounter-1",
    deviceId: device.id,
    state: "DRAFT_READY",
  };
  const firstDraft = {
    id: "first-draft",
    sessionId: session.id,
    encounterId: "encounter-1",
    version: 1,
    fields: [
      {
        field: "CHIEF_COMPLAINT",
        text: "保留第一段合成事实",
        sourceSpanIds: ["span-1"],
        uncertaintyPreserved: true,
      },
    ],
  };
  api.getClinicalScribeSessionHistory.mockResolvedValue([session]);
  api.getClinicalScribeSessionState.mockResolvedValue({
    session,
    capture: ready,
  });
  api.getClinicalScribeCaptureRun.mockResolvedValue(ready);
  api.getClinicalScribeNoteDraft.mockResolvedValue(firstDraft);
  const adopt = vi.fn(() => ({ outcome: "APPLIED" as const }));
  render(
    <RemoteClinicalScribeCard
      encounterId="encounter-1"
      patientCheckLabel="合成患者"
      onConfirmAdopt={adopt}
    />,
  );
  await screen.findByText("· 主诉：保留第一段合成事实");
  fireEvent.click(screen.getByLabelText("已核对当前患者（合成患者）"));
  fireEvent.click(screen.getByLabelText("已完成告知并取得本次明确同意"));
  const second = {
    ...session,
    id: "second-session",
    status: "RECORDING",
    version: 1,
  };
  api.startClinicalScribeSession.mockResolvedValue(second);
  api.getClinicalScribeSessionState.mockResolvedValue({
    session: second,
    capture: { ...ready, sessionId: second.id, state: "RECORDING" },
  });
  api.getClinicalScribeCaptureRun.mockResolvedValue({
    ...ready,
    sessionId: second.id,
    state: "RECORDING",
  });
  api.getClinicalScribeSessionHistory.mockResolvedValue([session, second]);
  fireEvent.click(screen.getByRole("button", { name: "续问诊录音" }));
  await waitFor(() =>
    expect(api.startClinicalScribeSession).toHaveBeenCalledTimes(1),
  );
  expect(adopt).not.toHaveBeenCalled();
  fireEvent.click(
    await screen.findByRole("button", { name: "核对第 1 段提炼" }),
  );
  await screen.findByText("· 主诉：保留第一段合成事实");
  fireEvent.click(screen.getByRole("button", { name: "✓ 追加到病历草稿" }));
  expect(adopt).toHaveBeenCalledWith(
    { subjective: "保留第一段合成事实" },
    {
      mode: "APPEND",
      sourceKey: JSON.stringify(["encounter-1", session.id, firstDraft.id, 1]),
    },
  );
});
it("ACI0360 double start clicks create one session", async () => {
  let resolve!: (value: unknown) => void;
  api.startClinicalScribeSession.mockReturnValue(
    new Promise((r) => {
      resolve = r;
    }),
  );
  render(
    <RemoteClinicalScribeCard
      encounterId="encounter-1"
      patientCheckLabel="合成患者"
      onConfirmAdopt={vi.fn()}
    />,
  );
  await screen.findByText("手机待命");
  fireEvent.click(screen.getByLabelText("已核对当前患者（合成患者）"));
  fireEvent.click(screen.getByLabelText("已完成告知并取得本次明确同意"));
  const button = screen.getByRole("button", { name: "开始问诊录音" });
  fireEvent.click(button);
  fireEvent.click(button);
  expect(api.startClinicalScribeSession).toHaveBeenCalledTimes(1);
  await act(async () => resolve({ ...session, status: "RECORDING" }));
});

it("ACI0360 offers explicit resume for a live microphone after a recording-session interruption", async () => {
  const current = { ...session, status: "RECORDING" as const, version: 1 };
  const run = {
    sessionId: session.id,
    encounterId: "encounter-1",
    deviceId: device.id,
    state: "INTERRUPTED",
    commandVersion: 1,
    acknowledgedCommandVersion: 1,
    activeRecordingMs: 1000,
  };
  api.getClinicalScribeSessionState.mockResolvedValue({
    session: current,
    capture: run,
  });
  api.getClinicalScribeCaptureRun.mockResolvedValue(run);
  api.transitionClinicalScribeSession.mockResolvedValue(current);
  render(
    <RemoteClinicalScribeCard
      encounterId="encounter-1"
      patientCheckLabel="合成患者"
      onConfirmAdopt={vi.fn()}
    />,
  );
  const resume = await screen.findByRole("button", { name: "▶ 继续" });
  expect(api.transitionClinicalScribeSession).not.toHaveBeenCalled();
  fireEvent.click(resume);
  await waitFor(() =>
    expect(api.transitionClinicalScribeSession).toHaveBeenCalledTimes(1),
  );
  expect(api.transitionClinicalScribeSession.mock.calls[0]?.[0]).toMatchObject({
    action: "RESUME",
    sessionId: session.id,
    expectedVersion: 1,
  });
});
