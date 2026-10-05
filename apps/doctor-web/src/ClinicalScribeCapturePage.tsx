import { useEffect, useRef, useState } from "react";
import { Button, Card, StatusBadge } from "@ai-clinic/ui";
import {
  armClinicalScribeCaptureDevice,
  finalizeClinicalScribeCapture,
  heartbeatClinicalScribeCaptureDevice,
  uploadClinicalScribeAudioChunk,
  type CaptureCommandView,
  type CaptureRunView,
} from "./api/clinic-api";
import { convertBrowserAudioToWav } from "./clinical-scribe/browser-pcm-wav";

const DEVICE_KEY = "ai-clinic-scribe-capture-device-id";
const SEGMENT_MS = 15_000;
const MAX_ACTIVE_MS = 30 * 60 * 1_000;

type PageState =
  | "idle"
  | "ready"
  | "recording"
  | "paused"
  | "uploading"
  | "processing"
  | "interrupted"
  | "failed";

function deviceId(): string {
  const existing = window.localStorage.getItem(DEVICE_KEY);
  if (existing) return existing;
  const created = crypto.randomUUID();
  window.localStorage.setItem(DEVICE_KEY, created);
  return created;
}

function statusCopy(state: PageState): {
  label: string;
  detail: string;
  tone: "neutral" | "success" | "warning" | "danger";
} {
  const copies: Record<
    PageState,
    {
      label: string;
      detail: string;
      tone: "neutral" | "success" | "warning" | "danger";
    }
  > = {
    idle: {
      label: "未启用",
      detail: "点击一次启用麦克风，之后由电脑端控制本次问诊。",
      tone: "neutral",
    },
    ready: {
      label: "待命",
      detail: "采音设备在线。请保持本页在前台并接通电源。",
      tone: "success",
    },
    recording: {
      label: "录音中",
      detail: "正在采集问诊声音并按短分片安全上传。",
      tone: "danger",
    },
    paused: {
      label: "已暂停",
      detail: "等待电脑端继续或结束。手机不会自行恢复录音。",
      tone: "warning",
    },
    uploading: {
      label: "上传中",
      detail: "正在提交最后一个短分片，请不要关闭页面。",
      tone: "warning",
    },
    processing: {
      label: "处理中",
      detail: "音频已封存，服务器正在转写并生成可编辑草稿。",
      tone: "neutral",
    },
    interrupted: {
      label: "已中断",
      detail: "页面隐藏或连接不稳定，已在本地暂停。请在电脑端明确继续或结束。",
      tone: "warning",
    },
    failed: {
      label: "采音失败",
      detail: "本次采音未继续。电脑端仍可使用手工病历。",
      tone: "danger",
    },
  };
  return copies[state];
}

async function sha256(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    await blob.arrayBuffer(),
  );
  return [...new Uint8Array(digest)]
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("");
}

export function ClinicalScribeCapturePage({
  onLogout,
}: {
  onLogout?: () => void;
}) {
  const [pageState, setPageState] = useState<PageState>("idle");
  const [message, setMessage] = useState<string>();
  const [activeMs, setActiveMs] = useState(0);
  const deviceIdRef = useRef(deviceId());
  const streamRef = useRef<MediaStream | undefined>(undefined);
  const wakeLockRef = useRef<{ release(): Promise<void> } | undefined>(
    undefined,
  );
  const recorderRef = useRef<MediaRecorder | undefined>(undefined);
  const segmentPartsRef = useRef<Blob[]>([]);
  const segmentTimerRef = useRef<number | undefined>(undefined);
  const segmentStartedAtRef = useRef<number | undefined>(undefined);
  const accumulatedMsRef = useRef(0);
  const reportedActiveMsRef = useRef(0);
  const sequenceRef = useRef(0);
  const runRef = useRef<CaptureRunView | undefined>(undefined);
  const stateRef = useRef<PageState>("idle");
  const handledCommandRef = useRef(0);
  const failuresRef = useRef(0);
  const heartbeatBusyRef = useRef(false);
  const commandChainRef = useRef(Promise.resolve());
  const pendingAckRef = useRef<
    | {
        commandVersion: number;
        state:
          | "RECORDING"
          | "PAUSED"
          | "UPLOADING"
          | "INTERRUPTED"
          | "FAILED"
          | "CONSENT_WITHDRAWN";
        activeRecordingMs: number;
      }
    | undefined
  >(undefined);

  function setState(next: PageState) {
    stateRef.current = next;
    setPageState(next);
  }

  async function requestWakeLock() {
    if (document.visibilityState !== "visible") return;
    const wakeLock = (
      navigator as Navigator & {
        wakeLock?: {
          request(type: "screen"): Promise<{ release(): Promise<void> }>;
        };
      }
    ).wakeLock;
    if (!wakeLock) return;
    try {
      wakeLockRef.current = await wakeLock.request("screen");
    } catch {
      // Screen wake lock is progressive enhancement; keep calm if unsupported or denied
    }
  }

  async function stopSegment(upload: boolean): Promise<void> {
    window.clearTimeout(segmentTimerRef.current);
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === "inactive") return;
    const blob = await new Promise<Blob>((resolve) => {
      recorder.addEventListener(
        "stop",
        () =>
          resolve(
            new Blob(segmentPartsRef.current, { type: recorder.mimeType }),
          ),
        { once: true },
      );
      recorder.stop();
    });
    recorderRef.current = undefined;
    segmentStartedAtRef.current = undefined;
    segmentPartsRef.current = [];
    if (!upload || blob.size === 0) return;
    const run = runRef.current;
    if (!run) throw new Error("采音会话已丢失，请在电脑端结束并改用手工病历。");
    const wav = await convertBrowserAudioToWav(blob);
    if (wav.blob.size > 1_048_576)
      throw new Error("录音分片超过 1MiB 安全上限。");
    await uploadClinicalScribeAudioChunk({
      encounterId: run.encounterId,
      sessionId: run.sessionId,
      deviceId: deviceIdRef.current,
      sequence: sequenceRef.current,
      durationMs: wav.durationMs,
      contentSha256: await sha256(wav.blob),
      blob: wav.blob,
    });
    sequenceRef.current += 1;
    accumulatedMsRef.current = Math.min(
      MAX_ACTIVE_MS,
      Math.max(
        reportedActiveMsRef.current,
        accumulatedMsRef.current + wav.durationMs,
      ),
    );
    setActiveMs(accumulatedMsRef.current);
  }

  function startSegment() {
    const stream = streamRef.current;
    if (!stream) throw new Error("麦克风未启用。");
    const mimeType = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find(
      (value) => MediaRecorder.isTypeSupported(value),
    );
    const recorder = new MediaRecorder(
      stream,
      mimeType ? { mimeType } : undefined,
    );
    segmentPartsRef.current = [];
    recorder.addEventListener("dataavailable", (event) => {
      if (event.data.size > 0) segmentPartsRef.current.push(event.data);
    });
    recorderRef.current = recorder;
    recorder.start();
    segmentStartedAtRef.current = performance.now();
    const remainingMs = Math.max(
      1_000,
      MAX_ACTIVE_MS - accumulatedMsRef.current - 500,
    );
    segmentTimerRef.current = window.setTimeout(
      () => {
        commandChainRef.current = commandChainRef.current
          .then(async () => {
            if (stateRef.current !== "recording") return;
            await stopSegment(true);
            if (accumulatedMsRef.current >= MAX_ACTIVE_MS) {
              setState("paused");
              setMessage("已达到 30 分钟上限，服务器将自动结束本次采音。");
              const run = runRef.current;
              if (run) {
                pendingAckRef.current = {
                  commandVersion: run.commandVersion,
                  state: "RECORDING",
                  activeRecordingMs: MAX_ACTIVE_MS,
                };
              }
              return;
            }
            startSegment();
          })
          .catch(interruptFromError);
      },
      Math.min(SEGMENT_MS, remainingMs),
    );
  }

  function acknowledge(
    command: CaptureCommandView,
    state: NonNullable<typeof pendingAckRef.current>["state"],
  ) {
    pendingAckRef.current = {
      commandVersion: command.version,
      state,
      activeRecordingMs: accumulatedMsRef.current,
    };
  }

  async function handleCommand(command: CaptureCommandView) {
    if (command.version <= handledCommandRef.current) return;
    handledCommandRef.current = command.version;
    const run = runRef.current;
    if (
      !run ||
      run.sessionId !== command.sessionId ||
      run.encounterId !== command.encounterId
    )
      return;
    if (command.action === "START" || command.action === "RESUME") {
      if (document.visibilityState !== "visible") {
        setState("interrupted");
        acknowledge(command, "INTERRUPTED");
        return;
      }
      setMessage(undefined);
      setState("recording");
      startSegment();
      acknowledge(command, "RECORDING");
      return;
    }
    if (command.action === "PAUSE") {
      await stopSegment(true);
      setState("paused");
      acknowledge(command, "PAUSED");
      return;
    }
    if (command.action === "WITHDRAW_CONSENT") {
      await stopSegment(false);
      setState("paused");
      acknowledge(command, "CONSENT_WITHDRAWN");
      setMessage("录音同意已撤回。未上传内容已丢弃，电脑端仍可手工记录。");
      return;
    }
    setState("uploading");
    await stopSegment(true);
    acknowledge(command, "UPLOADING");
    await heartbeatOnce();
    setState("processing");
    await finalizeClinicalScribeCapture({
      encounterId: command.encounterId,
      sessionId: command.sessionId,
      deviceId: deviceIdRef.current,
    });
    runRef.current = undefined;
    sequenceRef.current = 0;
    accumulatedMsRef.current = 0;
    setActiveMs(0);
    setState("ready");
    setMessage("本次录音已处理完成，可在电脑端查看 AI 结构化提炼提要。");
  }

  async function heartbeatOnce() {
    if (heartbeatBusyRef.current || stateRef.current === "idle") return;
    heartbeatBusyRef.current = true;
    const commandVersion = runRef.current?.commandVersion;
    const liveActiveMs =
      stateRef.current === "recording" &&
      segmentStartedAtRef.current !== undefined
        ? Math.min(
            MAX_ACTIVE_MS,
            Math.max(
              reportedActiveMsRef.current,
              accumulatedMsRef.current +
                Math.floor(performance.now() - segmentStartedAtRef.current),
            ),
          )
        : accumulatedMsRef.current;
    reportedActiveMsRef.current = liveActiveMs;
    if (stateRef.current === "recording") setActiveMs(liveActiveMs);
    const acknowledgement =
      pendingAckRef.current ??
      (stateRef.current === "recording" && commandVersion
        ? {
            commandVersion,
            state: "RECORDING" as const,
            activeRecordingMs: liveActiveMs,
          }
        : undefined);
    try {
      const result = await heartbeatClinicalScribeCaptureDevice({
        deviceId: deviceIdRef.current,
        ...(acknowledgement ? { acknowledgement } : {}),
      });
      failuresRef.current = 0;
      if (acknowledgement) pendingAckRef.current = undefined;
      if (result.run) {
        runRef.current = result.run;
        setActiveMs(result.run.activeRecordingMs);
        accumulatedMsRef.current = Math.max(
          accumulatedMsRef.current,
          result.run.activeRecordingMs,
        );
        reportedActiveMsRef.current = Math.max(
          reportedActiveMsRef.current,
          result.run.activeRecordingMs,
        );
        if (result.run.command) {
          commandChainRef.current = commandChainRef.current
            .then(() => handleCommand(result.run!.command!))
            .catch(interruptFromError);
        }
      }
    } catch (error) {
      failuresRef.current += 1;
      if (failuresRef.current >= 3) await interruptFromError(error);
    } finally {
      heartbeatBusyRef.current = false;
    }
  }

  async function interruptFromError(error: unknown) {
    if (stateRef.current === "recording") {
      try {
        await stopSegment(true);
      } catch {
        /* unconfirmed audio stays only in memory and is discarded */
      }
      const run = runRef.current;
      if (run?.command) acknowledge(run.command, "INTERRUPTED");
    }
    setState("interrupted");
    setMessage(
      error instanceof Error
        ? error.message
        : "连接中断，已在本地暂停。请在电脑端明确继续或结束。",
    );
  }

  async function enable() {
    setMessage(undefined);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;
      for (const track of stream.getAudioTracks()) {
        track.addEventListener(
          "ended",
          () => void interruptFromError(new Error("麦克风采音能力已失效。")),
        );
      }
      await requestWakeLock();
      const armed = await armClinicalScribeCaptureDevice(deviceIdRef.current);
      setState(armed.state === "BUSY" ? "interrupted" : "ready");
      if (armed.state === "BUSY") {
        setMessage(
          "检测到未结束的采音会话。已保持暂停，须由电脑端明确继续或结束。",
        );
      }
      await heartbeatOnce();
    } catch (error) {
      setState("failed");
      setMessage(error instanceof Error ? error.message : "无法启用麦克风。");
    }
  }

  useEffect(() => {
    const timer = window.setInterval(() => void heartbeatOnce(), 1_000);
    const onVisibility = () => {
      if (
        document.visibilityState === "hidden" &&
        stateRef.current === "recording"
      ) {
        void interruptFromError(new Error("页面已离开前台，录音已暂停。"));
      } else if (
        document.visibilityState === "visible" &&
        stateRef.current !== "idle"
      ) {
        void requestWakeLock();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(segmentTimerRef.current);
      document.removeEventListener("visibilitychange", onVisibility);
      if (recorderRef.current?.state !== "inactive")
        recorderRef.current?.stop();
      streamRef.current?.getTracks().forEach((track) => track.stop());
      void wakeLockRef.current?.release();
    };
  }, []);

  const copy = statusCopy(pageState);
  const minutes = String(Math.floor(activeMs / 60_000)).padStart(2, "0");
  const seconds = String(Math.floor((activeMs % 60_000) / 1_000)).padStart(
    2,
    "0",
  );

  return (
    <main className="scribe-capture-page">
      <header className="scribe-capture-header">
        <span className="brand-symbol">AI</span>
        <div>
          <strong>Clinic OS</strong>
          <small>问诊采音设备</small>
        </div>
        {onLogout && (
          <Button onClick={onLogout} variant="secondary">
            退出
          </Button>
        )}
      </header>
      <Card className="scribe-capture-card">
        <StatusBadge tone={copy.tone}>{copy.label}</StatusBadge>
        <h1>手机采音端</h1>
        <p>{copy.detail}</p>
        <div
          className="scribe-capture-timer"
          aria-label={`活动录音时长 ${minutes} 分 ${seconds} 秒`}
        >
          {minutes}:{seconds}
        </div>
        {message && (
          <p className="scribe-capture-message" role="alert">
            {message}
          </p>
        )}
        {activeMs >= 29 * 60 * 1_000 && activeMs < MAX_ACTIVE_MS && (
          <p className="scribe-capture-message" role="status">
            已录音 29 分钟，将在 30 分钟自动结束并提炼。
          </p>
        )}
        {pageState === "idle" || pageState === "failed" ? (
          <Button onClick={() => void enable()} variant="primary">
            启用麦克风并待命
          </Button>
        ) : (
          <div className="scribe-capture-guidance">
            <strong>手机端无需操作</strong>
            <span>开始、暂停、继续和结束均由电脑医生工作台控制。</span>
          </div>
        )}
        <ul>
          <li>保持本页在前台并保持屏幕点亮。</li>
          <li>页面隐藏或连续连接失败会立即暂停，不会自动恢复。</li>
          <li>拒绝录音不影响医生继续手工记录。</li>
        </ul>
      </Card>
    </main>
  );
}
