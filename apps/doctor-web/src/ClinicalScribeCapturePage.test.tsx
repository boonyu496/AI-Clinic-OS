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
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ClinicalScribeCapturePage } from "./ClinicalScribeCapturePage";

/* ------------------------------------------------------------------
 * 1. MediaRecorder 最小 mock（jsdom 不提供）
 * ------------------------------------------------------------------ */
class FakeMediaRecorder extends EventTarget {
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
  }

  stop() {
    this.state = "inactive";
    // 先发 dataavailable，再发 stop（顺序与真实 MediaRecorder 一致）
    this.dispatchEvent(
      new MessageEvent("dataavailable", {
        data: new Blob([new Uint8Array(100)], { type: "audio/webm" }),
      }),
    );
    this.dispatchEvent(new Event("stop"));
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
  // 确保每个测试有独立的 device-id
  localStorage.clear();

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
  cleanup();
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
});
