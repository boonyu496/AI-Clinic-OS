import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ClinicalScribeCapturePage } from "./ClinicalScribeCapturePage";

const api = vi.hoisted(() => ({
  armClinicalScribeCaptureDevice: vi.fn(),
  finalizeClinicalScribeCapture: vi.fn(),
  heartbeatClinicalScribeCaptureDevice: vi.fn(),
  uploadClinicalScribeAudioChunk: vi.fn(),
}));

const wav = vi.hoisted(() => ({
  convertBrowserAudioToWav: vi.fn(),
}));

vi.mock("./api/clinic-api", () => api);
vi.mock("./clinical-scribe/browser-pcm-wav", () => wav);

const device = {
  id: "00000000-0000-4000-8000-000000000009",
  state: "READY" as const,
  lastHeartbeatAt: "2026-09-16T00:00:00.000Z",
};

class FakeMediaRecorder {
  static isTypeSupported() {
    return true;
  }

  state = "inactive";
  mimeType = "audio/webm";
  private readonly listeners = new Map<string, Array<(event?: unknown) => void>>();

  addEventListener(type: string, listener: (event?: unknown) => void) {
    const current = this.listeners.get(type) ?? [];
    current.push(listener);
    this.listeners.set(type, current);
  }

  start() {
    this.state = "recording";
  }

  stop() {
    this.state = "inactive";
    for (const listener of this.listeners.get("dataavailable") ?? []) {
      listener({
        data: new Blob([new Uint8Array([1, 2, 3])], { type: this.mimeType }),
      });
    }
    for (const listener of this.listeners.get("stop") ?? []) listener();
  }
}

beforeEach(() => {
  window.localStorage.clear();
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: vi.fn().mockResolvedValue({
        getAudioTracks: () => [{ addEventListener: vi.fn() }],
        getTracks: () => [{ stop: vi.fn() }],
      }),
    },
  });
  Object.defineProperty(window, "MediaRecorder", {
    configurable: true,
    value: FakeMediaRecorder,
  });
  (
    window.MediaRecorder as unknown as { isTypeSupported: (type: string) => boolean }
  ).isTypeSupported = () => true;
  api.armClinicalScribeCaptureDevice.mockResolvedValue(device);
  api.heartbeatClinicalScribeCaptureDevice.mockResolvedValue({ device });
  api.uploadClinicalScribeAudioChunk.mockResolvedValue({ uploaded: true });
  api.finalizeClinicalScribeCapture.mockResolvedValue({
    sessionId: "session-1",
    encounterId: "encounter-1",
    deviceId: device.id,
    state: "DRAFT_READY",
    activeRecordingMs: 1_000,
    lastHeartbeatAt: "2026-09-16T00:00:01.000Z",
    commandVersion: 2,
    acknowledgedCommandVersion: 2,
    commandIssuedAt: "2026-09-16T00:00:01.000Z",
  });
  wav.convertBrowserAudioToWav.mockResolvedValue({
    blob: new Blob([new Uint8Array(64)], { type: "audio/wav" }),
    durationMs: 1_000,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("ClinicalScribeCapturePage (regression lock: start/stop/session binding)", () => {
  it("stays waiting for the workstation before the microphone is armed", () => {
    render(<ClinicalScribeCapturePage />);
    expect(screen.getByText("等待电脑工作台对接…")).toBeInTheDocument();
    expect(screen.queryByText("已对接")).not.toBeInTheDocument();
    expect(api.heartbeatClinicalScribeCaptureDevice).not.toHaveBeenCalled();
  });

  it("docks a patient only after heartbeat returns the active label", async () => {
    api.heartbeatClinicalScribeCaptureDevice.mockResolvedValue({
      device: {
        ...device,
        activeEncounterId: "encounter-1",
        activePatientLabel: "张强 · M001",
      },
    });
    render(<ClinicalScribeCapturePage />);
    fireEvent.click(
      screen.getByRole("button", { name: "🎙️ 启用麦克风并进入待命" }),
    );
    expect(await screen.findByText("张强 · M001")).toBeInTheDocument();
    expect(screen.getByText("已对接")).toBeInTheDocument();
    expect(api.armClinicalScribeCaptureDevice).toHaveBeenCalledTimes(1);
  });

  it("acknowledges STOP as UPLOADING before uploading the last chunk", async () => {
    const encounterId = "encounter-1";
    const sessionId = "session-1";
    const callOrder: string[] = [];
    const startRun = {
      sessionId,
      encounterId,
      deviceId: device.id,
      state: "STARTING" as const,
      activeRecordingMs: 0,
      lastHeartbeatAt: "2026-09-16T00:00:00.000Z",
      commandVersion: 1,
      acknowledgedCommandVersion: 0,
      commandIssuedAt: "2026-09-16T00:00:00.000Z",
      command: {
        version: 1,
        action: "START" as const,
        encounterId,
        sessionId,
      },
    };
    api.heartbeatClinicalScribeCaptureDevice.mockImplementation(
      async (input: {
        acknowledgement?: { state: string; commandVersion: number };
      }) => {
        if (input.acknowledgement?.state === "UPLOADING") {
          callOrder.push("ack-uploading");
          return {
            device: { ...device, state: "BUSY" },
            run: {
              ...startRun,
              state: "UPLOADING",
              commandVersion: 2,
              acknowledgedCommandVersion: 2,
              command: undefined,
            },
          };
        }
        if (input.acknowledgement?.state === "RECORDING") {
          callOrder.push("ack-recording");
          return {
            device: { ...device, state: "BUSY" },
            run: {
              ...startRun,
              state: "RECORDING",
              commandVersion: 2,
              acknowledgedCommandVersion: 1,
              command: {
                version: 2,
                action: "STOP" as const,
                encounterId,
                sessionId,
              },
            },
          };
        }
        return { device, run: startRun };
      },
    );
    api.uploadClinicalScribeAudioChunk.mockImplementation(async () => {
      callOrder.push("upload-chunk");
      return { uploaded: true };
    });
    wav.convertBrowserAudioToWav.mockImplementation(async () => {
      callOrder.push("convert-wav");
      return {
        blob: new Blob([new Uint8Array(64)], { type: "audio/wav" }),
        durationMs: 1_000,
      };
    });
    vi.spyOn(globalThis.crypto.subtle, "digest").mockResolvedValue(
      new ArrayBuffer(32),
    );

    render(<ClinicalScribeCapturePage />);
    fireEvent.click(
      screen.getByRole("button", { name: "🎙️ 启用麦克风并进入待命" }),
    );
    expect(await screen.findByText("正在就诊录音")).toBeInTheDocument();

    await waitFor(
      () => expect(api.finalizeClinicalScribeCapture).toHaveBeenCalledTimes(1),
      { timeout: 4_000 },
    );
    expect(callOrder.indexOf("ack-uploading")).toBeGreaterThanOrEqual(0);
    expect(callOrder.indexOf("ack-uploading")).toBeLessThan(
      callOrder.indexOf("convert-wav"),
    );
    expect(callOrder.indexOf("convert-wav")).toBeLessThan(
      callOrder.indexOf("upload-chunk"),
    );
    expect(api.finalizeClinicalScribeCapture).toHaveBeenCalledWith({
      encounterId,
      sessionId,
      deviceId: expect.any(String),
    });
  });

  it("applies a new session START after a previous capture on the same page", async () => {
    const encounterId = "encounter-1";
    let phase: "first" | "second" = "first";
    const firstStart = {
      sessionId: "session-1",
      encounterId,
      deviceId: device.id,
      state: "STARTING" as const,
      activeRecordingMs: 0,
      lastHeartbeatAt: "2026-09-16T00:00:00.000Z",
      commandVersion: 1,
      acknowledgedCommandVersion: 0,
      commandIssuedAt: "2026-09-16T00:00:00.000Z",
      command: {
        version: 1,
        action: "START" as const,
        encounterId,
        sessionId: "session-1",
      },
    };
    const secondStart = {
      ...firstStart,
      sessionId: "session-2",
      command: {
        version: 1,
        action: "START" as const,
        encounterId,
        sessionId: "session-2",
      },
    };
    const secondAcks: Array<{ sessionId?: string; commandVersion?: number }> =
      [];
    api.heartbeatClinicalScribeCaptureDevice.mockImplementation(
      async (input: {
        acknowledgement?: { state: string; commandVersion: number };
      }) => {
        if (phase === "second") {
          if (input.acknowledgement?.state === "RECORDING") {
            secondAcks.push({
              sessionId: secondStart.sessionId,
              commandVersion: input.acknowledgement.commandVersion,
            });
            return {
              device: { ...device, state: "BUSY" },
              run: {
                ...secondStart,
                state: "RECORDING",
                acknowledgedCommandVersion: 1,
                command: undefined,
              },
            };
          }
          return { device, run: secondStart };
        }
        if (input.acknowledgement?.state === "UPLOADING") {
          return {
            device: { ...device, state: "BUSY" },
            run: {
              ...firstStart,
              state: "UPLOADING",
              commandVersion: 2,
              acknowledgedCommandVersion: 2,
              command: undefined,
            },
          };
        }
        if (input.acknowledgement?.state === "RECORDING") {
          return {
            device: { ...device, state: "BUSY" },
            run: {
              ...firstStart,
              state: "RECORDING",
              commandVersion: 2,
              acknowledgedCommandVersion: 1,
              command: {
                version: 2,
                action: "STOP" as const,
                encounterId,
                sessionId: "session-1",
              },
            },
          };
        }
        return { device, run: firstStart };
      },
    );
    api.finalizeClinicalScribeCapture.mockImplementation(async () => {
      phase = "second";
      return {
        sessionId: "session-1",
        encounterId,
        deviceId: device.id,
        state: "DRAFT_READY",
        activeRecordingMs: 1_000,
        lastHeartbeatAt: "2026-09-16T00:00:01.000Z",
        commandVersion: 2,
        acknowledgedCommandVersion: 2,
        commandIssuedAt: "2026-09-16T00:00:01.000Z",
      };
    });
    vi.spyOn(globalThis.crypto.subtle, "digest").mockResolvedValue(
      new ArrayBuffer(32),
    );

    render(<ClinicalScribeCapturePage />);
    fireEvent.click(
      screen.getByRole("button", { name: "🎙️ 启用麦克风并进入待命" }),
    );
    expect(await screen.findByText("正在就诊录音")).toBeInTheDocument();
    await waitFor(
      () => expect(api.finalizeClinicalScribeCapture).toHaveBeenCalledTimes(1),
      { timeout: 4_000 },
    );
    expect(await screen.findByText("手机待命中")).toBeInTheDocument();
    await waitFor(() => expect(secondAcks.length).toBeGreaterThan(0), {
      timeout: 4_000,
    });
    expect(secondAcks[0]).toMatchObject({ commandVersion: 1 });
  });

  it("keeps RECORDING keep-alives on the handled START version until STOP is applied", async () => {
    const encounterId = "encounter-1";
    const sessionId = "session-1";
    const recordingVersions: number[] = [];
    const startRun = {
      sessionId,
      encounterId,
      deviceId: device.id,
      state: "STARTING" as const,
      activeRecordingMs: 0,
      lastHeartbeatAt: "2026-09-16T00:00:00.000Z",
      commandVersion: 1,
      acknowledgedCommandVersion: 0,
      commandIssuedAt: "2026-09-16T00:00:00.000Z",
      command: {
        version: 1,
        action: "START" as const,
        encounterId,
        sessionId,
      },
    };
    api.heartbeatClinicalScribeCaptureDevice.mockImplementation(
      async (input: {
        acknowledgement?: { state: string; commandVersion: number };
      }) => {
        if (input.acknowledgement?.state === "UPLOADING") {
          return {
            device: { ...device, state: "BUSY" },
            run: {
              ...startRun,
              state: "UPLOADING",
              commandVersion: 2,
              acknowledgedCommandVersion: 2,
              command: undefined,
            },
          };
        }
        if (input.acknowledgement?.state === "RECORDING") {
          recordingVersions.push(input.acknowledgement.commandVersion);
          return {
            device: { ...device, state: "BUSY" },
            run: {
              ...startRun,
              state: "RECORDING",
              commandVersion: 2,
              acknowledgedCommandVersion: 1,
              command: {
                version: 2,
                action: "STOP" as const,
                encounterId,
                sessionId,
              },
            },
          };
        }
        return { device, run: startRun };
      },
    );
    vi.spyOn(globalThis.crypto.subtle, "digest").mockResolvedValue(
      new ArrayBuffer(32),
    );

    render(<ClinicalScribeCapturePage />);
    fireEvent.click(
      screen.getByRole("button", { name: "🎙️ 启用麦克风并进入待命" }),
    );
    expect(await screen.findByText("正在就诊录音")).toBeInTheDocument();
    await waitFor(
      () => expect(api.finalizeClinicalScribeCapture).toHaveBeenCalledTimes(1),
      { timeout: 4_000 },
    );
    expect(recordingVersions.length).toBeGreaterThan(0);
    expect(recordingVersions.every((version) => version === 1)).toBe(true);
    expect(await screen.findByText("手机待命中")).toBeInTheDocument();
  });

  it("stops local recording when the computer has already finished the run", async () => {
    const encounterId = "encounter-1";
    const sessionId = "session-1";
    let phase: "start" | "done" = "start";
    api.heartbeatClinicalScribeCaptureDevice.mockImplementation(async () => {
      if (phase === "done") return { device };
      return {
        device,
        run: {
          sessionId,
          encounterId,
          deviceId: device.id,
          state: "STARTING" as const,
          activeRecordingMs: 0,
          lastHeartbeatAt: "2026-09-16T00:00:00.000Z",
          commandVersion: 1,
          acknowledgedCommandVersion: 0,
          commandIssuedAt: "2026-09-16T00:00:00.000Z",
          command: {
            version: 1,
            action: "START" as const,
            encounterId,
            sessionId,
          },
        },
      };
    });

    render(<ClinicalScribeCapturePage />);
    fireEvent.click(
      screen.getByRole("button", { name: "🎙️ 启用麦克风并进入待命" }),
    );
    expect(await screen.findByText("正在就诊录音")).toBeInTheDocument();
    phase = "done";
    expect(await screen.findByText("手机待命中")).toBeInTheDocument();
  });

  it("finalizes after STOP even when the last WebM chunk cannot be decoded", async () => {
    const encounterId = "encounter-1";
    const sessionId = "session-1";
    const startRun = {
      sessionId,
      encounterId,
      deviceId: device.id,
      state: "STARTING" as const,
      activeRecordingMs: 0,
      lastHeartbeatAt: "2026-09-16T00:00:00.000Z",
      commandVersion: 1,
      acknowledgedCommandVersion: 0,
      commandIssuedAt: "2026-09-16T00:00:00.000Z",
      command: {
        version: 1,
        action: "START" as const,
        encounterId,
        sessionId,
      },
    };
    api.heartbeatClinicalScribeCaptureDevice.mockImplementation(
      async (input: {
        acknowledgement?: { state: string; commandVersion: number };
      }) => {
        if (input.acknowledgement?.state === "UPLOADING") {
          return {
            device: { ...device, state: "BUSY" },
            run: {
              ...startRun,
              state: "UPLOADING",
              commandVersion: 2,
              acknowledgedCommandVersion: 2,
              command: undefined,
            },
          };
        }
        if (input.acknowledgement?.state === "RECORDING") {
          return {
            device: { ...device, state: "BUSY" },
            run: {
              ...startRun,
              state: "RECORDING",
              commandVersion: 2,
              acknowledgedCommandVersion: 1,
              command: {
                version: 2,
                action: "STOP" as const,
                encounterId,
                sessionId,
              },
            },
          };
        }
        return { device, run: startRun };
      },
    );
    wav.convertBrowserAudioToWav.mockRejectedValue(
      new Error("Unable to decode audio data"),
    );

    render(<ClinicalScribeCapturePage />);
    fireEvent.click(
      screen.getByRole("button", { name: "🎙️ 启用麦克风并进入待命" }),
    );
    expect(await screen.findByText("正在就诊录音")).toBeInTheDocument();
    await waitFor(
      () => expect(api.finalizeClinicalScribeCapture).toHaveBeenCalledTimes(1),
      { timeout: 4_000 },
    );
    expect(api.uploadClinicalScribeAudioChunk).not.toHaveBeenCalled();
    expect(await screen.findByText("手机待命中")).toBeInTheDocument();
    expect(screen.queryByText("采音已中断")).not.toBeInTheDocument();
    expect(
      screen.queryByText("Unable to decode audio data"),
    ).not.toBeInTheDocument();
  });

  it("uploads the STOP tail to the session that recorded it even if a new run appears mid-ack", async () => {
    const encounterId = "encounter-1";
    const firstSessionId = "session-1";
    const secondSessionId = "session-2";
    const firstStart = {
      sessionId: firstSessionId,
      encounterId,
      deviceId: device.id,
      state: "STARTING" as const,
      activeRecordingMs: 0,
      lastHeartbeatAt: "2026-09-16T00:00:00.000Z",
      commandVersion: 1,
      acknowledgedCommandVersion: 0,
      commandIssuedAt: "2026-09-16T00:00:00.000Z",
      command: {
        version: 1,
        action: "START" as const,
        encounterId,
        sessionId: firstSessionId,
      },
    };
    const secondStart = {
      ...firstStart,
      sessionId: secondSessionId,
      command: {
        version: 1,
        action: "START" as const,
        encounterId,
        sessionId: secondSessionId,
      },
    };
    api.heartbeatClinicalScribeCaptureDevice.mockImplementation(
      async (input: {
        acknowledgement?: { state: string; commandVersion: number };
      }) => {
        if (input.acknowledgement?.state === "UPLOADING") {
          return {
            device: { ...device, state: "BUSY" },
            run: secondStart,
          };
        }
        if (input.acknowledgement?.state === "RECORDING") {
          return {
            device: { ...device, state: "BUSY" },
            run: {
              ...firstStart,
              state: "RECORDING",
              commandVersion: 2,
              acknowledgedCommandVersion: 1,
              command: {
                version: 2,
                action: "STOP" as const,
                encounterId,
                sessionId: firstSessionId,
              },
            },
          };
        }
        return { device, run: firstStart };
      },
    );
    vi.spyOn(globalThis.crypto.subtle, "digest").mockResolvedValue(
      new ArrayBuffer(32),
    );

    render(<ClinicalScribeCapturePage />);
    fireEvent.click(
      screen.getByRole("button", { name: "🎙️ 启用麦克风并进入待命" }),
    );
    expect(await screen.findByText("正在就诊录音")).toBeInTheDocument();
    await waitFor(
      () => expect(api.finalizeClinicalScribeCapture).toHaveBeenCalled(),
      { timeout: 4_000 },
    );
    expect(api.uploadClinicalScribeAudioChunk).toHaveBeenCalledWith(
      expect.objectContaining({
        encounterId,
        sessionId: firstSessionId,
      }),
    );
    expect(
      api.uploadClinicalScribeAudioChunk.mock.calls.every(
        (call) => call[0]?.sessionId === firstSessionId,
      ),
    ).toBe(true);
    expect(api.finalizeClinicalScribeCapture).toHaveBeenCalledWith({
      encounterId,
      sessionId: firstSessionId,
      deviceId: expect.any(String),
    });
  });
});
