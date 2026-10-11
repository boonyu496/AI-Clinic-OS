/**
 * ClinicalScribeCapturePage.test.tsx
 * G1-02-B / SCRIBE-H5-01 — 前端采音页面 happy-path 测试
 *
 * 策略：使用真实计时器（不 fake timers），让 setInterval 心跳自然触发。
 * waitFor 可正常工作；每个测试给 8 s 超时以容纳 1-2 次心跳间隔。
 *
 * 覆盖场景：
 *  1. 启用麦克风并待命（arm + 初始 heartbeat）
 *  2. 接收 START 命令 → state = recording
 *  3. 接收 PAUSE 命令 → state = paused
 *  4. 接收 STOP 命令 → 上传 + finalize → 显示完成提示
 *  5. 接收 WITHDRAW_CONSENT → 同意撤回提示，不上传音频
 *  6. 录音中页面隐藏 → state = interrupted
 */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { convertBrowserAudioToWav } from "./clinical-scribe/browser-pcm-wav";
import { ClinicalScribeCapturePage } from "./ClinicalScribeCapturePage";

/* ------------------------------------------------------------------
 * 1. MediaRecorder 最小 mock（jsdom 不提供）
 * ------------------------------------------------------------------ */
class FakeMediaRecorder extends EventTarget {
  static deferredStops: (() => void)[] = [];
  static deferStop = false;
  static starts = 0;
  static dataSize = 100;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  static isTypeSupported(_: string) {
    return false;
  }
  mimeType = "";
  state: "inactive" | "recording" | "paused" = "inactive";

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  constructor(_stream: MediaStream, _opts?: MediaRecorderOptions) {
    super();
  }

  start() {
    this.state = "recording";
    FakeMediaRecorder.starts += 1;
  }

  stop() {
    this.state = "inactive";
    const emit = () => {
      // 先发 dataavailable，再发 stop（顺序与真实 MediaRecorder 一致）
      this.dispatchEvent(
        new MessageEvent("dataavailable", {
          data: new Blob([new Uint8Array(FakeMediaRecorder.dataSize)], {
            type: "audio/webm",
          }),
        }),
      );
      this.dispatchEvent(new Event("stop"));
    };
    if (FakeMediaRecorder.deferStop) FakeMediaRecorder.deferredStops.push(emit);
    else emit();
  }

  pause() {
    this.state = "paused";
  }

  resume() {
    this.state = "recording";
  }
}

Object.defineProperty(globalThis, "MediaRecorder", {
  writable: true,
  value: FakeMediaRecorder,
});

/* ------------------------------------------------------------------
 * 2. navigator.mediaDevices.getUserMedia stub
 * ------------------------------------------------------------------ */
const fakeTrack = {
  addEventListener: vi.fn(),
  stop: vi.fn(),
  kind: "audio",
} as unknown as MediaStreamTrack;

const fakeStream = {
  getAudioTracks: () => [fakeTrack],
  getTracks: () => [fakeTrack],
} as unknown as MediaStream;

Object.defineProperty(globalThis.navigator, "mediaDevices", {
  writable: true,
  value: {
    getUserMedia: vi.fn().mockResolvedValue(fakeStream),
  },
});

/* ------------------------------------------------------------------
 * 3. WakeLock stub
 * ------------------------------------------------------------------ */
Object.defineProperty(globalThis.navigator, "wakeLock", {
  writable: true,
  value: { request: vi.fn().mockResolvedValue({ release: vi.fn() }) },
});

/* ------------------------------------------------------------------
 * 4. clinic-api mock
 * ------------------------------------------------------------------ */
const api = vi.hoisted(() => ({
  armClinicalScribeCaptureDevice: vi.fn(),
  heartbeatClinicalScribeCaptureDevice: vi.fn(),
  uploadClinicalScribeAudioChunk: vi.fn(),
  finalizeClinicalScribeCapture: vi.fn(),
  maskPatientLabel: (label: string) => {
    const trimmed = label.trim();
    if (!trimmed) return "";
    const parts = trimmed.split(/(\s*·\s*|\s+)/);
    const name = parts[0] ?? "";
    const masked =
      name.length <= 1
        ? `${name}*`
        : name.length === 2
          ? `${name.charAt(0)}*`
          : `${name.charAt(0)}${"*".repeat(name.length - 2)}${name.charAt(name.length - 1)}`;
    parts[0] = masked;
    return parts.join("");
  },
}));

vi.mock("./api/clinic-api", () => api);

/* ------------------------------------------------------------------
 * 5. convertBrowserAudioToWav stub（跳过真实 AudioContext 依赖）
 * ------------------------------------------------------------------ */
vi.mock("./clinical-scribe/browser-pcm-wav", () => ({
  convertBrowserAudioToWav: vi.fn().mockResolvedValue({
    blob: new Blob([new Uint8Array(200)], { type: "audio/wav" }),
    durationMs: 500,
  }),
}));

/* ------------------------------------------------------------------
 * Helpers
 * ------------------------------------------------------------------ */
function readyDevice() {
  return {
    id: "device-001",
    state: "READY" as const,
    lastHeartbeatAt: new Date().toISOString(),
  };
}

type CommandAction = "START" | "PAUSE" | "RESUME" | "STOP" | "WITHDRAW_CONSENT";

function captureRun(command?: {
  version: number;
  action: CommandAction;
  encounterId: string;
  sessionId: string;
}) {
  return {
    sessionId: "session-001",
    encounterId: "encounter-001",
    deviceId: "device-001",
    state: "RECORDING" as const,
    activeRecordingMs: 0,
    lastHeartbeatAt: new Date().toISOString(),
    commandVersion: command?.version ?? 1,
    acknowledgedCommandVersion: 0,
    commandIssuedAt: new Date().toISOString(),
    ...(command ? { command } : {}),
  };
}

const START_CMD = {
  version: 1,
  action: "START" as CommandAction,
  encounterId: "encounter-001",
  sessionId: "session-001",
};

/** 等待时长（真实计时器，心跳间隔 1000ms） */
const HB_TIMEOUT = 5_000;

/* ------------------------------------------------------------------
 * Setup / Teardown
 * ------------------------------------------------------------------ */
beforeEach(() => {
  vi.mocked(navigator.mediaDevices.getUserMedia)
    .mockReset()
    .mockResolvedValue(fakeStream);
  FakeMediaRecorder.dataSize = 100;
  // 确保每个测试有独立的 device-id
  localStorage.clear();
  FakeMediaRecorder.deferStop = false;
  FakeMediaRecorder.deferredStops = [];
  FakeMediaRecorder.starts = 0;
  vi.mocked(convertBrowserAudioToWav).mockResolvedValue({
    blob: new Blob([new Uint8Array(200)], { type: "audio/wav" }),
    durationMs: 500,
  });

  if (globalThis.crypto?.subtle) {
    vi.spyOn(globalThis.crypto.subtle, "digest").mockResolvedValue(
      new Uint8Array(32).buffer,
    );
  }

  api.armClinicalScribeCaptureDevice.mockResolvedValue(readyDevice());
  // 默认：心跳无活跃采音会话
  api.heartbeatClinicalScribeCaptureDevice.mockResolvedValue({
    device: readyDevice(),
  });
  api.uploadClinicalScribeAudioChunk.mockResolvedValue({ replayed: false });
  api.finalizeClinicalScribeCapture.mockResolvedValue({
    ...captureRun(),
    state: "DRAFT_READY",
  });
});

afterEach(() => {
  FakeMediaRecorder.deferStop = false;
  FakeMediaRecorder.deferredStops.splice(0).forEach((emit) => emit());
  cleanup();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  // 恢复 visibilityState（测试 6 会修改它）
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    value: "visible",
  });
});

/* ------------------------------------------------------------------
 * Test Suite
 * ------------------------------------------------------------------ */
describe("ClinicalScribeCapturePage", () => {
  it("1. 启用麦克风后呈现「待命」状态", { timeout: 10_000 }, async () => {
    render(<ClinicalScribeCapturePage />);
    // 初始状态：显示"未启用"
    expect(screen.getByText("未启用")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "启用麦克风并待命" }));

    // arm 被调用
    await waitFor(
      () => expect(api.armClinicalScribeCaptureDevice).toHaveBeenCalledTimes(1),
      { timeout: HB_TIMEOUT },
    );
    // 状态变为"待命"
    await waitFor(() => expect(screen.getByText("待命")).toBeInTheDocument(), {
      timeout: HB_TIMEOUT,
    });
  });

  it("2. 接收 START 命令后进入录音状态", { timeout: 10_000 }, async () => {
    // 第 1 次心跳（来自 enable()）→ 无采音会话
    // 第 2 次心跳（来自 setInterval）→ 有 START 命令
    api.heartbeatClinicalScribeCaptureDevice
      .mockResolvedValueOnce({ device: readyDevice() })
      .mockResolvedValue({
        device: readyDevice(),
        run: captureRun(START_CMD),
      });

    render(<ClinicalScribeCapturePage />);
    fireEvent.click(screen.getByRole("button", { name: "启用麦克风并待命" }));

    await waitFor(() => expect(screen.getByText("待命")).toBeInTheDocument(), {
      timeout: HB_TIMEOUT,
    });

    // 等待 setInterval 心跳处理 START 命令
    await waitFor(
      () => expect(screen.getByText("录音中")).toBeInTheDocument(),
      { timeout: HB_TIMEOUT },
    );
  });

  it("3. 接收 PAUSE 命令后进入已暂停状态", { timeout: 15_000 }, async () => {
    api.heartbeatClinicalScribeCaptureDevice
      .mockResolvedValueOnce({ device: readyDevice() }) // enable 内心跳
      .mockResolvedValueOnce({
        // START
        device: readyDevice(),
        run: captureRun(START_CMD),
      })
      .mockResolvedValue({
        // PAUSE
        device: readyDevice(),
        run: captureRun({
          version: 2,
          action: "PAUSE",
          encounterId: "encounter-001",
          sessionId: "session-001",
        }),
      });

    render(<ClinicalScribeCapturePage />);
    fireEvent.click(screen.getByRole("button", { name: "启用麦克风并待命" }));
    await waitFor(() => screen.getByText("录音中"), { timeout: HB_TIMEOUT });

    await waitFor(
      () => expect(screen.getByText("已暂停")).toBeInTheDocument(),
      { timeout: HB_TIMEOUT },
    );
  });

  it(
    "4. 接收 STOP 命令 → 上传分片 + finalize → 显示完成提示",
    { timeout: 15_000 },
    async () => {
      api.heartbeatClinicalScribeCaptureDevice
        .mockResolvedValueOnce({ device: readyDevice() })
        .mockResolvedValueOnce({
          device: readyDevice(),
          run: captureRun(START_CMD),
        })
        .mockResolvedValue({
          device: readyDevice(),
          run: captureRun({
            version: 2,
            action: "STOP",
            encounterId: "encounter-001",
            sessionId: "session-001",
          }),
        });

      render(<ClinicalScribeCapturePage />);
      fireEvent.click(screen.getByRole("button", { name: "启用麦克风并待命" }));
      await waitFor(() => screen.getByText("录音中"), { timeout: HB_TIMEOUT });

      await waitFor(
        () =>
          expect(api.finalizeClinicalScribeCapture).toHaveBeenCalledTimes(1),
        { timeout: HB_TIMEOUT },
      );
      await waitFor(
        () =>
          expect(screen.getByText(/本次录音已处理完成/u)).toBeInTheDocument(),
        { timeout: HB_TIMEOUT },
      );
    },
  );

  it(
    "5. 接收 WITHDRAW_CONSENT → 同意撤回提示，不上传音频",
    { timeout: 15_000 },
    async () => {
      api.heartbeatClinicalScribeCaptureDevice
        .mockResolvedValueOnce({ device: readyDevice() })
        .mockResolvedValueOnce({
          device: readyDevice(),
          run: captureRun(START_CMD),
        })
        .mockResolvedValue({
          device: readyDevice(),
          run: captureRun({
            version: 2,
            action: "WITHDRAW_CONSENT",
            encounterId: "encounter-001",
            sessionId: "session-001",
          }),
        });

      render(<ClinicalScribeCapturePage />);
      fireEvent.click(screen.getByRole("button", { name: "启用麦克风并待命" }));
      await waitFor(() => screen.getByText("录音中"), { timeout: HB_TIMEOUT });

      await waitFor(
        () => expect(screen.getByText("已暂停")).toBeInTheDocument(),
        { timeout: HB_TIMEOUT },
      );
      await waitFor(
        () => expect(screen.getByText(/录音同意已撤回/u)).toBeInTheDocument(),
        { timeout: HB_TIMEOUT },
      );
      // stopSegment(false) → 不上传音频
      expect(api.uploadClinicalScribeAudioChunk).not.toHaveBeenCalled();
    },
  );

  it(
    "6. 录音中页面隐藏 → state 变为 interrupted",
    { timeout: 15_000 },
    async () => {
      api.heartbeatClinicalScribeCaptureDevice
        .mockResolvedValueOnce({ device: readyDevice() })
        .mockResolvedValue({
          device: readyDevice(),
          run: captureRun(START_CMD),
        });

      render(<ClinicalScribeCapturePage />);
      fireEvent.click(screen.getByRole("button", { name: "启用麦克风并待命" }));
      await waitFor(() => screen.getByText("录音中"), { timeout: HB_TIMEOUT });

      // 模拟页面进入隐藏状态
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        value: "hidden",
      });
      document.dispatchEvent(new Event("visibilitychange"));

      await waitFor(
        () => expect(screen.getByText("已中断")).toBeInTheDocument(),
        { timeout: HB_TIMEOUT },
      );
    },
  );

  it(
    "7. 心跳返回当前患者时展示脱敏患者卡片与已对接徽章",
    { timeout: 15_000 },
    async () => {
      api.heartbeatClinicalScribeCaptureDevice.mockResolvedValue({
        device: {
          ...readyDevice(),
          activeEncounterId: "encounter-001",
          activePatientLabel: "李小明 · 男 38岁",
        },
      });

      render(<ClinicalScribeCapturePage />);
      expect(screen.getByText("等待电脑工作台对接…")).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "启用麦克风并待命" }));

      // 验证姓名脱敏：李小明 -> 李*明
      await waitFor(
        () => expect(screen.getByText("李*明 · 男 38岁")).toBeInTheDocument(),
        { timeout: HB_TIMEOUT },
      );
      expect(screen.getByText("已对接")).toBeInTheDocument();
      // 头像显示首字
      expect(screen.getByText("李")).toBeInTheDocument();
    },
  );

  it(
    "8. 电脑端切换患者时触发换人 Toast 并无缝漫游切换卡片",
    { timeout: 15_000 },
    async () => {
      let patientLabel = "张三";
      api.heartbeatClinicalScribeCaptureDevice.mockImplementation(async () => ({
        device: {
          ...readyDevice(),
          activeEncounterId: patientLabel === "张三" ? "enc-1" : "enc-2",
          activePatientLabel: patientLabel,
        },
      }));

      render(<ClinicalScribeCapturePage />);
      fireEvent.click(screen.getByRole("button", { name: "启用麦克风并待命" }));

      // 第一位患者：张三 -> 张*
      await waitFor(() => expect(screen.getByText("张*")).toBeInTheDocument(), {
        timeout: HB_TIMEOUT,
      });

      // 模拟电脑端切换至第二位患者
      patientLabel = "欧阳修远 · 门诊";

      await waitFor(
        () => expect(screen.getByText("欧**远 · 门诊")).toBeInTheDocument(),
        { timeout: HB_TIMEOUT },
      );
      // Toast 显示换人提示
      expect(
        screen.getByText(/已自动切换对接：欧\*\*远 · 门诊/),
      ).toBeInTheDocument();
    },
  );
});

it(
  "ACI0311: switching encounter with the same masked label stops old recording",
  { timeout: 10000 },
  async () => {
    const first = {
      ...readyDevice(),
      activeEncounterId: "encounter-001",
      activePatientLabel: "张*",
    };
    api.heartbeatClinicalScribeCaptureDevice.mockResolvedValue({
      device: first,
      run: captureRun(START_CMD),
    });
    render(<ClinicalScribeCapturePage />);
    fireEvent.click(screen.getByRole("button", { name: /启用麦克风/ }));
    await waitFor(() => expect(screen.getByText("录音中")).toBeTruthy(), {
      timeout: HB_TIMEOUT,
    });
    api.heartbeatClinicalScribeCaptureDevice.mockResolvedValue({
      device: { ...first, activeEncounterId: "encounter-002" },
    });
    await waitFor(() => expect(screen.getByText("待命")).toBeTruthy(), {
      timeout: 2500,
    });
    expect(api.uploadClinicalScribeAudioChunk).not.toHaveBeenCalled();
  },
);

function boundDevice(encounterId = "encounter-001") {
  return {
    ...readyDevice(),
    activeEncounterId: encounterId,
    activePatientLabel: "张*",
    bindingVersion: 1,
  };
}
const nextStart = {
  ...START_CMD,
  encounterId: "encounter-002",
  sessionId: "session-002",
};
function nextRun() {
  return {
    ...captureRun(nextStart),
    encounterId: nextStart.encounterId,
    sessionId: nextStart.sessionId,
  };
}
async function startBoundCapture() {
  api.heartbeatClinicalScribeCaptureDevice.mockResolvedValue({
    device: boundDevice(),
    run: captureRun(START_CMD),
  });
  render(<ClinicalScribeCapturePage />);
  fireEvent.click(screen.getByRole("button", { name: /启用麦克风/ }));
  await waitFor(() => expect(screen.getByText("录音中")).toBeTruthy(), {
    timeout: HB_TIMEOUT,
  });
}
function switchToNext() {
  api.heartbeatClinicalScribeCaptureDevice.mockResolvedValue({
    device: boundDevice("encounter-002"),
    run: nextRun(),
  });
}
function pauseOld() {
  api.heartbeatClinicalScribeCaptureDevice.mockResolvedValue({
    device: boundDevice(),
    run: captureRun({ ...START_CMD, version: 2, action: "PAUSE" }),
  });
}
it(
  "waits for deferred old recorder stop and discards its bytes before new START",
  { timeout: 15000 },
  async () => {
    await startBoundCapture();
    FakeMediaRecorder.deferStop = true;
    pauseOld();
    await waitFor(
      () => expect(FakeMediaRecorder.deferredStops.length).toBe(1),
      { timeout: HB_TIMEOUT },
    );
    switchToNext();
    await waitFor(() => expect(screen.getByText("待命")).toBeTruthy(), {
      timeout: HB_TIMEOUT,
    });
    expect(FakeMediaRecorder.starts).toBe(1);
    FakeMediaRecorder.deferStop = false;
    FakeMediaRecorder.deferredStops.splice(0).forEach((emit) => emit());
    await waitFor(() => expect(FakeMediaRecorder.starts).toBe(2), {
      timeout: HB_TIMEOUT,
    });
    expect(api.uploadClinicalScribeAudioChunk).not.toHaveBeenCalled();
  },
);
it(
  "discards conversion completing after a same-label encounter switch",
  { timeout: 15000 },
  async () => {
    let release!: (
      value: Awaited<ReturnType<typeof convertBrowserAudioToWav>>,
    ) => void;
    vi.mocked(convertBrowserAudioToWav).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    await startBoundCapture();
    pauseOld();
    await waitFor(() => expect(release).toBeTypeOf("function"), {
      timeout: HB_TIMEOUT,
    });
    switchToNext();
    await waitFor(() => expect(FakeMediaRecorder.starts).toBe(2), {
      timeout: HB_TIMEOUT,
    });
    release({ blob: new Blob([new Uint8Array(200)]), durationMs: 500 });
    await waitFor(() => expect(FakeMediaRecorder.starts).toBe(2), {
      timeout: HB_TIMEOUT,
    });
    expect(api.uploadClinicalScribeAudioChunk).not.toHaveBeenCalled();
  },
);
it(
  "an in-flight upload retains old identity and cannot advance the next session counters",
  { timeout: 15000 },
  async () => {
    let release!: () => void;
    api.uploadClinicalScribeAudioChunk.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ replayed: false });
        }),
    );
    await startBoundCapture();
    pauseOld();
    await waitFor(() => expect(release).toBeTypeOf("function"), {
      timeout: HB_TIMEOUT,
    });
    expect(api.uploadClinicalScribeAudioChunk.mock.calls[0]?.[0]).toMatchObject(
      { encounterId: "encounter-001", sessionId: "session-001", sequence: 0 },
    );
    switchToNext();
    await waitFor(() => expect(FakeMediaRecorder.starts).toBe(2), {
      timeout: HB_TIMEOUT,
    });
    release();
    await waitFor(() => expect(FakeMediaRecorder.starts).toBe(2), {
      timeout: HB_TIMEOUT,
    });
    expect(screen.getByText(/加密已上传: 0 分片/)).toBeTruthy();
  },
);
it(
  "late finalization cannot reset or overwrite a new patient's recording",
  { timeout: 15000 },
  async () => {
    let release!: (value: ReturnType<typeof captureRun>) => void;
    api.finalizeClinicalScribeCapture.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    await startBoundCapture();
    api.heartbeatClinicalScribeCaptureDevice.mockResolvedValue({
      device: boundDevice(),
      run: captureRun({ ...START_CMD, version: 2, action: "STOP" }),
    });
    await waitFor(() => expect(release).toBeTypeOf("function"), {
      timeout: HB_TIMEOUT,
    });
    switchToNext();
    try {
      await waitFor(() => expect(FakeMediaRecorder.starts).toBe(2), {
        timeout: HB_TIMEOUT,
      });
    } finally {
      release(captureRun());
    }
    await waitFor(() => expect(FakeMediaRecorder.starts).toBe(2), {
      timeout: HB_TIMEOUT,
    });
    expect(screen.queryByText(/本次录音已处理完成/)).toBeNull();
  },
);

it(
  "does not replace a live microphone stream through reconnect while capture is still active",
  { timeout: 10000 },
  async () => {
    await startBoundCapture();
    api.heartbeatClinicalScribeCaptureDevice.mockRejectedValueOnce(
      new Error("controlled connection failure"),
    );
    await waitFor(
      () =>
        expect(
          screen.getByRole("button", { name: "启用麦克风并待命" }),
        ).toBeDisabled(),
      { timeout: HB_TIMEOUT },
    );
    expect(FakeMediaRecorder.starts).toBe(1);
  },
);
it(
  "clearing the binding discards recording and never runs a stale START",
  { timeout: 10000 },
  async () => {
    await startBoundCapture();
    api.heartbeatClinicalScribeCaptureDevice.mockResolvedValue({
      device: { ...readyDevice(), bindingVersion: 2 },
      run: captureRun(START_CMD),
    });
    await waitFor(() => expect(screen.getByText("待命")).toBeTruthy(), {
      timeout: HB_TIMEOUT,
    });
    expect(FakeMediaRecorder.starts).toBe(1);
    expect(api.uploadClinicalScribeAudioChunk).not.toHaveBeenCalled();
  },
);
it(
  "label correction in the same encounter does not stop or restart recording",
  { timeout: 10000 },
  async () => {
    await startBoundCapture();
    api.heartbeatClinicalScribeCaptureDevice.mockResolvedValue({
      device: {
        ...boundDevice(),
        activePatientLabel: "李*",
        bindingVersion: 2,
      },
      run: captureRun(START_CMD),
    });
    await waitFor(() => expect(screen.getByText("李*")).toBeTruthy(), {
      timeout: HB_TIMEOUT,
    });
    expect(FakeMediaRecorder.starts).toBe(1);
    expect(screen.getByText("录音中")).toBeTruthy();
  },
);

function sendStop(version = 2) {
  api.heartbeatClinicalScribeCaptureDevice.mockResolvedValue({
    device: boundDevice(),
    run: captureRun({ ...START_CMD, version, action: "STOP" }),
  });
}
function stopWasAcknowledged(version = 2) {
  return api.heartbeatClinicalScribeCaptureDevice.mock.calls.some(
    ([input]) =>
      input.acknowledgement?.state === "UPLOADING" &&
      input.acknowledgement?.commandVersion === version &&
      input.acknowledgement?.sessionId === "session-001" &&
      input.acknowledgement?.encounterId === "encounter-001",
  );
}

it(
  "W11 STOP acknowledges actual stop while conversion is pending, never finalizes early",
  { timeout: 10000 },
  async () => {
    let release!: (
      value: Awaited<ReturnType<typeof convertBrowserAudioToWav>>,
    ) => void;
    vi.mocked(convertBrowserAudioToWav).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    await startBoundCapture();
    sendStop();
    await waitFor(() => expect(release).toBeTypeOf("function"), {
      timeout: HB_TIMEOUT,
    });
    try {
      expect(api.uploadClinicalScribeAudioChunk).not.toHaveBeenCalled();
      await waitFor(() => expect(stopWasAcknowledged()).toBe(true), {
        timeout: 1200,
      });
      expect(api.finalizeClinicalScribeCapture).not.toHaveBeenCalled();
    } finally {
      release({ blob: new Blob([new Uint8Array(200)]), durationMs: 500 });
    }
    await waitFor(
      () => expect(api.finalizeClinicalScribeCapture).toHaveBeenCalledTimes(1),
      { timeout: HB_TIMEOUT },
    );
  },
);

it(
  "W11 STOP acknowledgement does not wait for the tail upload response",
  { timeout: 10000 },
  async () => {
    let release!: () => void;
    api.uploadClinicalScribeAudioChunk.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ replayed: false });
        }),
    );
    await startBoundCapture();
    sendStop();
    await waitFor(() => expect(release).toBeTypeOf("function"), {
      timeout: HB_TIMEOUT,
    });
    try {
      await waitFor(() => expect(stopWasAcknowledged()).toBe(true), {
        timeout: 1200,
      });
      expect(api.finalizeClinicalScribeCapture).not.toHaveBeenCalled();
    } finally {
      release();
    }
    await waitFor(
      () => expect(api.finalizeClinicalScribeCapture).toHaveBeenCalledTimes(1),
      { timeout: HB_TIMEOUT },
    );
  },
);

it(
  "W11 STOP overtakes a PAUSE waiting for conversion without losing the prior tail",
  { timeout: 10000 },
  async () => {
    let release!: (
      value: Awaited<ReturnType<typeof convertBrowserAudioToWav>>,
    ) => void;
    vi.mocked(convertBrowserAudioToWav).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    await startBoundCapture();
    pauseOld();
    await waitFor(() => expect(release).toBeTypeOf("function"), {
      timeout: HB_TIMEOUT,
    });
    sendStop(3);
    try {
      await waitFor(() => expect(stopWasAcknowledged(3)).toBe(true), {
        timeout: 2200,
      });
      expect(api.finalizeClinicalScribeCapture).not.toHaveBeenCalled();
    } finally {
      release({ blob: new Blob([new Uint8Array(200)]), durationMs: 500 });
    }
    await waitFor(
      () => expect(api.finalizeClinicalScribeCapture).toHaveBeenCalledTimes(1),
      { timeout: HB_TIMEOUT },
    );
    expect(api.uploadClinicalScribeAudioChunk).toHaveBeenCalledTimes(1);
    expect(
      api.heartbeatClinicalScribeCaptureDevice.mock.calls
        .filter(([input]) => input.acknowledgement?.state === "PAUSED")
        .every(([input]) => input.acknowledgement.commandVersion === 2),
    ).toBe(true);
  },
);

it(
  "W11 empty recorder output remains visible and never requests AI finalization",
  { timeout: 10000 },
  async () => {
    FakeMediaRecorder.dataSize = 0;
    await startBoundCapture();
    sendStop();
    await waitFor(
      () =>
        expect(screen.getByText(/未产生可用音频|未上传任何音频/)).toBeTruthy(),
      { timeout: HB_TIMEOUT },
    );
    expect(api.uploadClinicalScribeAudioChunk).not.toHaveBeenCalled();
    expect(api.finalizeClinicalScribeCapture).not.toHaveBeenCalled();
  },
);

it(
  "W11 STOP waits for the physical stop event and drains a superseded PAUSE tail",
  { timeout: 12000 },
  async () => {
    let release!: (
      value: Awaited<ReturnType<typeof convertBrowserAudioToWav>>,
    ) => void;
    vi.mocked(convertBrowserAudioToWav).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    await startBoundCapture();
    FakeMediaRecorder.deferStop = true;
    pauseOld();
    await waitFor(
      () => expect(FakeMediaRecorder.deferredStops).toHaveLength(1),
      { timeout: HB_TIMEOUT },
    );
    sendStop(3);
    await waitFor(() => expect(screen.getByText("上传中")).toBeTruthy(), {
      timeout: HB_TIMEOUT,
    });
    expect(stopWasAcknowledged(3)).toBe(false);
    expect(api.finalizeClinicalScribeCapture).not.toHaveBeenCalled();
    FakeMediaRecorder.deferredStops.splice(0).forEach((emit) => emit());
    await waitFor(() => expect(release).toBeTypeOf("function"), {
      timeout: HB_TIMEOUT,
    });
    try {
      await waitFor(() => expect(stopWasAcknowledged(3)).toBe(true), {
        timeout: HB_TIMEOUT,
      });
      expect(screen.getByText("上传中")).toBeTruthy();
      expect(api.finalizeClinicalScribeCapture).not.toHaveBeenCalled();
    } finally {
      release({ blob: new Blob([new Uint8Array(200)]), durationMs: 500 });
    }
    await waitFor(
      () => expect(api.finalizeClinicalScribeCapture).toHaveBeenCalledTimes(1),
      { timeout: HB_TIMEOUT },
    );
    expect(api.uploadClinicalScribeAudioChunk).toHaveBeenCalledTimes(1);
    expect(
      api.heartbeatClinicalScribeCaptureDevice.mock.calls.some(
        ([input]) => input.acknowledgement?.state === "FAILED",
      ),
    ).toBe(false);
  },
);

it.each(["conversion", "upload"] as const)(
  "W11 %s failure after physical STOP is visible and cannot finalize",
  { timeout: 10000 },
  async (boundary) => {
    const failure = new Error(`W11 ${boundary} unavailable`);
    if (boundary === "conversion")
      vi.mocked(convertBrowserAudioToWav).mockRejectedValueOnce(failure);
    else api.uploadClinicalScribeAudioChunk.mockRejectedValueOnce(failure);
    await startBoundCapture();
    sendStop();
    await waitFor(
      () => expect(screen.getByText(failure.message)).toBeTruthy(),
      { timeout: HB_TIMEOUT },
    );
    expect(stopWasAcknowledged()).toBe(true);
    expect(api.finalizeClinicalScribeCapture).not.toHaveBeenCalled();
    await waitFor(
      () =>
        expect(
          api.heartbeatClinicalScribeCaptureDevice.mock.calls.some(
            ([input]) =>
              input.acknowledgement?.state === "FAILED" &&
              input.acknowledgement?.commandVersion === 2,
          ),
        ).toBe(true),
      { timeout: HB_TIMEOUT },
    );
  },
);

it(
  "W11 successful earlier chunk does not hide a failed resumed tail",
  { timeout: 12000 },
  async () => {
    await startBoundCapture();
    pauseOld();
    await waitFor(
      () => expect(api.uploadClinicalScribeAudioChunk).toHaveBeenCalledTimes(1),
      { timeout: HB_TIMEOUT },
    );
    await waitFor(() => expect(screen.getByText("已暂停")).toBeTruthy(), {
      timeout: HB_TIMEOUT,
    });
    api.heartbeatClinicalScribeCaptureDevice.mockResolvedValue({
      device: boundDevice(),
      run: captureRun({ ...START_CMD, version: 3, action: "RESUME" }),
    });
    await waitFor(() => expect(FakeMediaRecorder.starts).toBe(2), {
      timeout: HB_TIMEOUT,
    });
    api.uploadClinicalScribeAudioChunk.mockRejectedValueOnce(
      new Error("tail upload failed"),
    );
    sendStop(4);
    await waitFor(
      () => expect(screen.getByText("tail upload failed")).toBeTruthy(),
      { timeout: HB_TIMEOUT },
    );
    expect(stopWasAcknowledged(4)).toBe(true);
    expect(api.finalizeClinicalScribeCapture).not.toHaveBeenCalled();
    expect(
      api.uploadClinicalScribeAudioChunk.mock.calls.map(
        ([input]) => input.sequence,
      ),
    ).toEqual([0, 1]);
  },
);

it(
  "W11 rejected STOP acknowledgement never finalizes an uploaded tail",
  { timeout: 12000 },
  async () => {
    await startBoundCapture();
    const stop = captureRun({ ...START_CMD, version: 2, action: "STOP" });
    api.heartbeatClinicalScribeCaptureDevice.mockImplementation(
      async (input) => {
        if (input.acknowledgement?.state === "UPLOADING")
          throw new Error("stop acknowledgement rejected");
        return { device: boundDevice(), run: stop };
      },
    );
    await waitFor(
      () => expect(screen.getByText(/停止确认尚未送达/)).toBeTruthy(),
      { timeout: HB_TIMEOUT },
    );
    expect(stopWasAcknowledged()).toBe(true);
    expect(api.uploadClinicalScribeAudioChunk).toHaveBeenCalledTimes(1);
    expect(api.finalizeClinicalScribeCapture).not.toHaveBeenCalled();
  },
);

describe("ACI0358 page presence", () => {
  it("heartbeats and docks on open without microphone permission or another scan", async () => {
    api.heartbeatClinicalScribeCaptureDevice.mockResolvedValue({
      device: {
        ...readyDevice(),
        bindingVersion: 1,
        activeEncounterId: "encounter-current",
        activePatientLabel: "测* · 门诊",
      },
    });
    render(<ClinicalScribeCapturePage />);
    await waitFor(
      () => expect(api.heartbeatClinicalScribeCaptureDevice).toHaveBeenCalled(),
      { timeout: 2000 },
    );
    expect(api.armClinicalScribeCaptureDevice).toHaveBeenCalledTimes(1);
    expect(FakeMediaRecorder.starts).toBe(0);
    expect(screen.getByText("测* · 门诊")).toBeInTheDocument();
    await waitFor(
      () =>
        expect(
          api.heartbeatClinicalScribeCaptureDevice.mock.calls.length,
        ).toBeGreaterThan(1),
      { timeout: 2500 },
    );
  });
  it("never acknowledges recording from presence alone without a microphone", async () => {
    api.heartbeatClinicalScribeCaptureDevice.mockResolvedValue({
      device: readyDevice(),
      run: captureRun(START_CMD),
    });
    render(<ClinicalScribeCapturePage />);
    await waitFor(
      () => expect(api.heartbeatClinicalScribeCaptureDevice).toHaveBeenCalled(),
      { timeout: 2000 },
    );
    await waitFor(
      () =>
        expect(api.heartbeatClinicalScribeCaptureDevice).toHaveBeenCalledWith(
          expect.objectContaining({
            acknowledgement: expect.objectContaining({ state: "INTERRUPTED" }),
          }),
        ),
      { timeout: 2500 },
    );
    expect(FakeMediaRecorder.starts).toBe(0);
  });
});

it(
  "ACI0359 starts the next segment in the same encounter after finalize without an empty heartbeat",
  { timeout: 12000 },
  async () => {
    await startBoundCapture();
    const stop = { ...START_CMD, version: 2, action: "STOP" as CommandAction };
    api.heartbeatClinicalScribeCaptureDevice.mockResolvedValue({
      device: boundDevice(),
      run: captureRun(stop),
    });
    await waitFor(
      () => expect(api.finalizeClinicalScribeCapture).toHaveBeenCalledTimes(1),
      { timeout: HB_TIMEOUT },
    );
    await waitFor(() =>
      expect(screen.getByText(/本次录音已处理完成/)).toBeTruthy(),
    );
    const next = { ...START_CMD, sessionId: "session-002" };
    api.heartbeatClinicalScribeCaptureDevice.mockResolvedValue({
      device: boundDevice(),
      run: {
        ...captureRun(next),
        sessionId: next.sessionId,
        state: "STARTING",
      },
    });
    await waitFor(() => expect(FakeMediaRecorder.starts).toBe(2), {
      timeout: HB_TIMEOUT,
    });
    expect(screen.getByText("录音中")).toBeTruthy();
    await waitFor(
      () =>
        expect(api.heartbeatClinicalScribeCaptureDevice).toHaveBeenCalledWith(
          expect.objectContaining({
            acknowledgement: expect.objectContaining({
              sessionId: next.sessionId,
              commandVersion: 1,
              state: "RECORDING",
              activeRecordingMs: expect.any(Number),
            }),
          }),
        ),
      { timeout: HB_TIMEOUT },
    );
  },
);

it(
  "ACI0359 heartbeat echoes do not count the same recording interval twice",
  { timeout: 10000 },
  async () => {
    let clock = 1000;
    vi.spyOn(performance, "now").mockImplementation(() => clock);
    api.heartbeatClinicalScribeCaptureDevice.mockImplementation(
      async (input) => ({
        device: boundDevice(),
        run: {
          ...captureRun(START_CMD),
          activeRecordingMs: input.acknowledgement?.activeRecordingMs ?? 0,
        },
      }),
    );
    render(<ClinicalScribeCapturePage />);
    fireEvent.click(screen.getByRole("button", { name: /启用麦克风/ }));
    await waitFor(() => expect(screen.getByText("录音中")).toBeTruthy());
    clock = 2000;
    await waitFor(
      () =>
        expect(
          api.heartbeatClinicalScribeCaptureDevice.mock.calls.some(
            ([i]) => i.acknowledgement?.activeRecordingMs === 1000,
          ),
        ).toBe(true),
      { timeout: HB_TIMEOUT },
    );
    const count = api.heartbeatClinicalScribeCaptureDevice.mock.calls.length;
    clock = 3000;
    await waitFor(
      () =>
        expect(
          api.heartbeatClinicalScribeCaptureDevice.mock.calls.length,
        ).toBeGreaterThan(count),
      { timeout: HB_TIMEOUT },
    );
    expect(
      api.heartbeatClinicalScribeCaptureDevice.mock.calls.at(-1)?.[0]
        .acknowledgement?.activeRecordingMs,
    ).toBe(2000);
  },
);

it(
  "ACI0360 hidden page acknowledges interruption after the START command has already cleared",
  { timeout: 15000 },
  async () => {
    api.heartbeatClinicalScribeCaptureDevice
      .mockResolvedValueOnce({ device: readyDevice() })
      .mockResolvedValue({ device: readyDevice(), run: captureRun(START_CMD) });
    render(<ClinicalScribeCapturePage />);
    fireEvent.click(screen.getByRole("button", { name: "启用麦克风并待命" }));
    await waitFor(() => screen.getByText("录音中"), { timeout: HB_TIMEOUT });
    api.heartbeatClinicalScribeCaptureDevice.mockResolvedValue({
      device: readyDevice(),
      run: { ...captureRun(), acknowledgedCommandVersion: 1 },
    });
    await new Promise((r) => setTimeout(r, 1100));
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "hidden",
    });
    document.dispatchEvent(new Event("visibilitychange"));
    await waitFor(
      () =>
        expect(api.heartbeatClinicalScribeCaptureDevice).toHaveBeenCalledWith(
          expect.objectContaining({
            microphoneReady: false,
            acknowledgement: expect.objectContaining({
              sessionId: "session-001",
              encounterId: "encounter-001",
              commandVersion: 1,
              state: "INTERRUPTED",
            }),
          }),
        ),
      { timeout: HB_TIMEOUT },
    );
  },
);
it(
  "ACI0360 finalization failure preserves the server processing phase instead of acknowledging FAILED",
  { timeout: 15000 },
  async () => {
    const stop = { ...START_CMD, version: 2, action: "STOP" as CommandAction };
    api.heartbeatClinicalScribeCaptureDevice
      .mockResolvedValueOnce({ device: readyDevice() })
      .mockResolvedValueOnce({
        device: readyDevice(),
        run: captureRun(START_CMD),
      })
      .mockResolvedValue({ device: readyDevice(), run: captureRun(stop) });
    api.finalizeClinicalScribeCapture.mockRejectedValue(
      new Error("controlled provider unavailable"),
    );
    render(<ClinicalScribeCapturePage />);
    fireEvent.click(screen.getByRole("button", { name: "启用麦克风并待命" }));
    await screen.findByText(
      "controlled provider unavailable",
      {},
      { timeout: 10000 },
    );
    expect(screen.getByText("提炼暂不可用")).toBeTruthy();
    await new Promise((r) => setTimeout(r, 1100));
    expect(
      api.heartbeatClinicalScribeCaptureDevice.mock.calls.some(
        (call) => call[0].acknowledgement?.state === "FAILED",
      ),
    ).toBe(false);
    expect(
      api.heartbeatClinicalScribeCaptureDevice.mock.calls.some(
        (call) => call[0].acknowledgement?.state === "UPLOADING",
      ),
    ).toBe(true);
  },
);

it(
  "ACI0360 withdrawal freezes already reported duration and discards audio even when capture is interrupted",
  { timeout: 15000 },
  async () => {
    let clock = 1000;
    vi.spyOn(performance, "now").mockImplementation(() => clock);
    await startBoundCapture();
    clock = 5000;
    const withdrawal = {
      ...START_CMD,
      version: 2,
      action: "WITHDRAW_CONSENT" as CommandAction,
    };
    api.heartbeatClinicalScribeCaptureDevice.mockResolvedValue({
      device: boundDevice(),
      run: {
        ...captureRun(withdrawal),
        state: "INTERRUPTED",
        activeRecordingMs: 4000,
      },
    });
    await screen.findByText(/录音同意已撤回/, {}, { timeout: HB_TIMEOUT });
    await waitFor(
      () =>
        expect(api.heartbeatClinicalScribeCaptureDevice).toHaveBeenCalledWith(
          expect.objectContaining({
            acknowledgement: expect.objectContaining({
              state: "CONSENT_WITHDRAWN",
              activeRecordingMs: 4000,
            }),
          }),
        ),
      { timeout: HB_TIMEOUT },
    );
    expect(api.uploadClinicalScribeAudioChunk).not.toHaveBeenCalled();
  },
);

// ACI-0361 R1 regressions derived verbatim from VR-036101 independent probes.
it(
  "R1 microphone lifecycle: delayed reconnect must not stop the stream after START becomes active",
  { timeout: 15000 },
  async () => {
    const oldStop = vi.fn();
    const oldTrack = {
      readyState: "live",
      enabled: true,
      addEventListener: vi.fn(),
      stop: oldStop,
    };
    const oldStream = {
      getAudioTracks: () => [oldTrack],
      getTracks: () => [oldTrack],
    } as unknown as MediaStream;
    const replacementStop = vi.fn();
    const replacementTrack = {
      readyState: "live",
      enabled: true,
      addEventListener: vi.fn(),
      stop: replacementStop,
    };
    const replacement = {
      getAudioTracks: () => [replacementTrack],
      getTracks: () => [replacementTrack],
    } as unknown as MediaStream;
    vi.mocked(navigator.mediaDevices.getUserMedia).mockResolvedValueOnce(
      oldStream,
    );
    render(<ClinicalScribeCapturePage />);
    fireEvent.click(screen.getByRole("button", { name: /启用麦克风/ }));
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "启用麦克风并待命" }),
      ).toBeNull(),
    );
    api.heartbeatClinicalScribeCaptureDevice.mockRejectedValueOnce(
      new Error("controlled transient failure"),
    );
    await screen.findByRole(
      "button",
      { name: "启用麦克风并待命" },
      { timeout: 5000 },
    );
    let resolve!: (value: MediaStream) => void;
    vi.mocked(navigator.mediaDevices.getUserMedia).mockReturnValueOnce(
      new Promise((r) => (resolve = r)),
    );
    fireEvent.click(screen.getByRole("button", { name: "启用麦克风并待命" }));
    api.heartbeatClinicalScribeCaptureDevice.mockResolvedValue({
      device: {
        ...readyDevice(),
        activeEncounterId: "encounter-001",
        bindingVersion: 1,
      },
      run: captureRun(START_CMD),
    });
    await screen.findByText("录音中", {}, { timeout: 5000 });
    expect(FakeMediaRecorder.starts).toBe(1);
    await act(async () => resolve(replacement));
    console.log("INDEPENDENT_RECONNECT_RACE", {
      starts: FakeMediaRecorder.starts,
      oldTrackStops: oldStop.mock.calls.length,
    });
    expect(oldStop).not.toHaveBeenCalled();
    expect(replacementStop).toHaveBeenCalledTimes(1);
    expect(screen.getByText("录音中")).toBeInTheDocument();
  },
);

it("R1 microphone lifecycle: late microphone permission after unmount releases its new stream", async () => {
  let resolve!: (value: MediaStream) => void;
  const stop = vi.fn();
  const track = {
    readyState: "live",
    enabled: true,
    addEventListener: vi.fn(),
    stop,
  };
  const stream = {
    getAudioTracks: () => [track],
    getTracks: () => [track],
  } as unknown as MediaStream;
  vi.mocked(navigator.mediaDevices.getUserMedia).mockReturnValueOnce(
    new Promise((r) => (resolve = r)),
  );
  const view = render(<ClinicalScribeCapturePage />);
  fireEvent.click(screen.getByRole("button", { name: /启用麦克风/ }));
  view.unmount();
  await act(async () => resolve(stream));
  console.log("INDEPENDENT_UNMOUNT_LATE_STREAM", {
    trackStops: stop.mock.calls.length,
  });
  expect(stop).toHaveBeenCalledTimes(1);
});

it(
  "R1 microphone lifecycle: late permission rejection must not hide active recording",
  { timeout: 15000 },
  async () => {
    const oldStop = vi.fn();
    const oldTrack = {
      readyState: "live",
      enabled: true,
      addEventListener: vi.fn(),
      stop: oldStop,
    };
    const oldStream = {
      getAudioTracks: () => [oldTrack],
      getTracks: () => [oldTrack],
    } as unknown as MediaStream;
    vi.mocked(navigator.mediaDevices.getUserMedia).mockResolvedValueOnce(
      oldStream,
    );
    render(<ClinicalScribeCapturePage />);
    fireEvent.click(screen.getByRole("button", { name: /启用麦克风/ }));
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "启用麦克风并待命" }),
      ).toBeNull(),
    );
    api.heartbeatClinicalScribeCaptureDevice.mockRejectedValueOnce(
      new Error("controlled transient failure"),
    );
    await screen.findByRole(
      "button",
      { name: "启用麦克风并待命" },
      { timeout: 5000 },
    );
    let reject!: (error: Error) => void;
    vi.mocked(navigator.mediaDevices.getUserMedia).mockReturnValueOnce(
      new Promise((_, j) => (reject = j)),
    );
    fireEvent.click(screen.getByRole("button", { name: "启用麦克风并待命" }));
    api.heartbeatClinicalScribeCaptureDevice.mockResolvedValue({
      device: {
        ...readyDevice(),
        activeEncounterId: "encounter-001",
        bindingVersion: 1,
      },
      run: captureRun(START_CMD),
    });
    await screen.findByText("录音中", {}, { timeout: 5000 });
    expect(FakeMediaRecorder.starts).toBe(1);
    await act(async () =>
      reject(new Error("controlled late permission denial")),
    );
    console.log("INDEPENDENT_RECONNECT_RACE", {
      starts: FakeMediaRecorder.starts,
      oldTrackStops: oldStop.mock.calls.length,
    });
    expect(screen.getByText("录音中")).toBeInTheDocument();
  },
);

it("R1 microphone lifecycle: overlapping microphone acquisitions are single flight", async () => {
  vi.mocked(navigator.mediaDevices.getUserMedia).mockImplementation(
    () => new Promise(() => {}),
  );
  render(<ClinicalScribeCapturePage />);
  const button = screen.getByRole("button", { name: /启用麦克风/ });
  fireEvent.click(button);
  fireEvent.click(button);
  console.log("INDEPENDENT_MIC_CONCURRENT_REQUESTS", {
    calls: vi.mocked(navigator.mediaDevices.getUserMedia).mock.calls.length,
  });
  expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledTimes(1);
});

function trackedMicrophone() {
  const track = new EventTarget();
  const stop = vi.fn();
  Object.assign(track, { readyState: "live", enabled: true, stop });
  const stream = {
    getAudioTracks: () => [track],
    getTracks: () => [track],
  } as unknown as MediaStream;
  return { track, stream, stop };
}
it(
  "R1 microphone compatibility: initial permission can finish after idle Encounter binding changes",
  { timeout: 10000 },
  async () => {
    let resolve!: (stream: MediaStream) => void;
    const microphone = trackedMicrophone();
    vi.mocked(navigator.mediaDevices.getUserMedia).mockReturnValueOnce(
      new Promise((r) => (resolve = r)),
    );
    render(<ClinicalScribeCapturePage />);
    fireEvent.click(screen.getByRole("button", { name: /启用麦克风/ }));
    api.heartbeatClinicalScribeCaptureDevice.mockResolvedValue({
      device: boundDevice("encounter-002"),
    });
    await screen.findByText("张*", {}, { timeout: 5000 });
    await act(async () => resolve(microphone.stream));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /启用麦克风/ })).toBeNull(),
    );
    expect(microphone.stop).not.toHaveBeenCalled();
    expect(FakeMediaRecorder.starts).toBe(0);
    api.heartbeatClinicalScribeCaptureDevice.mockResolvedValue({
      device: boundDevice("encounter-002"),
      run: nextRun(),
    });
    await screen.findByText("录音中", {}, { timeout: 5000 });
    expect(FakeMediaRecorder.starts).toBe(1);
  },
);
it("R1 microphone compatibility: current permission denial remains visible and can be retried", async () => {
  vi.mocked(navigator.mediaDevices.getUserMedia).mockRejectedValueOnce(
    new Error("controlled current permission denial"),
  );
  render(<ClinicalScribeCapturePage />);
  fireEvent.click(screen.getByRole("button", { name: /启用麦克风/ }));
  await screen.findByText("controlled current permission denial");
  expect(screen.getByText("采音失败")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /启用麦克风/ }));
  await waitFor(() =>
    expect(screen.queryByRole("button", { name: /启用麦克风/ })).toBeNull(),
  );
  expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledTimes(2);
  expect(FakeMediaRecorder.starts).toBe(0);
});
it(
  "R1 microphone compatibility: an idle replacement ignores the former track ended event",
  { timeout: 10000 },
  async () => {
    const old = trackedMicrophone();
    const current = trackedMicrophone();
    vi.mocked(navigator.mediaDevices.getUserMedia).mockResolvedValueOnce(
      old.stream,
    );
    render(<ClinicalScribeCapturePage />);
    fireEvent.click(screen.getByRole("button", { name: /启用麦克风/ }));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /启用麦克风/ })).toBeNull(),
    );
    api.heartbeatClinicalScribeCaptureDevice.mockRejectedValueOnce(
      new Error("controlled transient failure"),
    );
    await screen.findByRole(
      "button",
      { name: /启用麦克风/ },
      { timeout: 5000 },
    );
    vi.mocked(navigator.mediaDevices.getUserMedia).mockResolvedValueOnce(
      current.stream,
    );
    fireEvent.click(screen.getByRole("button", { name: /启用麦克风/ }));
    await waitFor(() => expect(old.stop).toHaveBeenCalledTimes(1));
    await act(async () => old.track.dispatchEvent(new Event("ended")));
    expect(current.stop).not.toHaveBeenCalled();
    expect(screen.getByText("待命")).toBeInTheDocument();
    expect(screen.queryByText("麦克风采音能力已失效。")).toBeNull();
  },
);
it(
  "R1 microphone compatibility: double click keeps the first acquisition and a later idle reconnect can proceed",
  { timeout: 10000 },
  async () => {
    let resolve!: (stream: MediaStream) => void;
    const first = trackedMicrophone();
    const second = trackedMicrophone();
    vi.mocked(navigator.mediaDevices.getUserMedia).mockReturnValueOnce(
      new Promise((r) => (resolve = r)),
    );
    render(<ClinicalScribeCapturePage />);
    const button = screen.getByRole("button", { name: /启用麦克风/ });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledTimes(1);
    await act(async () => resolve(first.stream));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /启用麦克风/ })).toBeNull(),
    );
    expect(first.stop).not.toHaveBeenCalled();
    api.heartbeatClinicalScribeCaptureDevice.mockRejectedValueOnce(
      new Error("controlled transient failure"),
    );
    await screen.findByRole(
      "button",
      { name: /启用麦克风/ },
      { timeout: 5000 },
    );
    vi.mocked(navigator.mediaDevices.getUserMedia).mockResolvedValueOnce(
      second.stream,
    );
    fireEvent.click(screen.getByRole("button", { name: /启用麦克风/ }));
    await waitFor(() => expect(first.stop).toHaveBeenCalledTimes(1));
    expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledTimes(2);
    expect(second.stop).not.toHaveBeenCalled();
  },
);
