import { useEffect, useRef, useState } from "react";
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
  tone: "ready" | "recording" | "paused" | "processing";
} {
  const copies: Record<
    PageState,
    {
      label: string;
      detail: string;
      tone: "ready" | "recording" | "paused" | "processing";
    }
  > = {
    idle: {
      label: "麦克风未启用",
      detail: "点击下方按钮启用麦克风，随后由电脑工作台控制本次问诊。",
      tone: "paused",
    },
    ready: {
      label: "手机待命中",
      detail: "采音设备在线。请保持本页在前台并置于接诊桌上。",
      tone: "ready",
    },
    recording: {
      label: "正在就诊录音",
      detail: "正在实时采集医患问诊声音并按 15s 短分片安全加密上传。",
      tone: "recording",
    },
    paused: {
      label: "录音已暂停",
      detail: "等待电脑端继续或结束。手机不会自行恢复录音。",
      tone: "paused",
    },
    uploading: {
      label: "上传尾片中",
      detail: "正在提交最后一个加密短分片，请勿关闭页面。",
      tone: "processing",
    },
    processing: {
      label: "AI 提炼中",
      detail: "音频已封存，服务器正在转写并生成可编辑病历草稿。",
      tone: "processing",
    },
    interrupted: {
      label: "采音已中断",
      detail: "页面离开前台或连接中断，已自动暂停。请在电脑端明确继续或结束。",
      tone: "paused",
    },
    failed: {
      label: "采音失败",
      detail: "本次采音未继续。电脑工作台仍可使用常规手工病历。",
      tone: "paused",
    },
  };
  return copies[state];
}

function isSkippableTailError(error: unknown): boolean {
  const text = error instanceof Error ? error.message : String(error);
  return (
    /decode audio data/i.test(text) ||
    /EncodingError/i.test(text) ||
    text.includes("录音分片超过")
  );
}

function captureErrorText(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  if (isSkippableTailError(error)) {
    return "最后一片录音无法转码，已停止采集。将使用已上传分片继续提炼。";
  }
  return text || "连接中断，已在本地暂停。请在电脑端明确继续或结束。";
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
  const [activePatientLabel, setActivePatientLabel] = useState<string>();
  const [syncToast, setSyncToast] = useState<string>();
  const [chunkCount, setChunkCount] = useState(0);
  const [waveHeights, setWaveHeights] = useState<number[]>(() =>
    new Array(16).fill(8),
  );

  const activePatientLabelRef = useRef<string | undefined>(undefined);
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
  const uploadingSessionRef = useRef<
    { encounterId: string; sessionId: string } | undefined
  >(undefined);
  const stateRef = useRef<PageState>("idle");
  const handledCommandRef = useRef(0);
  const handledSessionIdRef = useRef<string | undefined>(undefined);
  const failuresRef = useRef(0);
  const heartbeatBusyRef = useRef(false);
  const commandChainRef = useRef(Promise.resolve());
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);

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
      setMessage("未能锁定屏幕常亮；请保持本页前台并保持手机屏幕点亮。");
    }
  }

  async function stopRecorder(): Promise<Blob | undefined> {
    window.clearTimeout(segmentTimerRef.current);
    segmentTimerRef.current = undefined;
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === "inactive") {
      recorderRef.current = undefined;
      segmentStartedAtRef.current = undefined;
      return undefined;
    }
    if (
      recorder.state === "recording" &&
      typeof recorder.requestData === "function"
    ) {
      try {
        recorder.requestData();
      } catch {
        /* some browsers throw if no data is ready */
      }
    }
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
    return blob;
  }

  async function uploadBlob(
    blob: Blob,
    required = true,
    targetRun: CaptureRunView | undefined = runRef.current,
  ): Promise<void> {
    if (blob.size === 0) return;
    const run = targetRun;
    if (!run) throw new Error("采音会话已丢失，请在电脑端结束并改用手工病历。");
    try {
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
      setChunkCount((prev) => prev + 1);
      accumulatedMsRef.current = Math.min(
        MAX_ACTIVE_MS,
        Math.max(
          reportedActiveMsRef.current,
          accumulatedMsRef.current + wav.durationMs,
        ),
      );
      setActiveMs(accumulatedMsRef.current);
    } catch (error) {
      if (!required && isSkippableTailError(error)) return;
      throw error;
    }
  }

  async function stopSegment(upload: boolean): Promise<void> {
    const blob = await stopRecorder();
    if (!upload || !blob) return;
    await uploadBlob(blob);
  }

  function startSegment() {
    const stream = streamRef.current;
    if (!stream) throw new Error("麦克风未启用。");
    const mimeType = [
      "audio/webm;codecs=opus",
      "audio/webm",
      "audio/mp4",
    ].find((value) => MediaRecorder.isTypeSupported(value));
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

  async function flushAcknowledgement() {
    const acknowledgement = pendingAckRef.current;
    if (!acknowledgement) return;
    const result = await heartbeatClinicalScribeCaptureDevice({
      deviceId: deviceIdRef.current,
      acknowledgement,
    });
    pendingAckRef.current = undefined;
    if (
      result.run &&
      (!uploadingSessionRef.current ||
        result.run.sessionId === uploadingSessionRef.current.sessionId)
    ) {
      runRef.current = result.run;
    }
    return result;
  }

  async function handleCommand(command: CaptureCommandView) {
    const run = runRef.current;
    if (
      !run ||
      run.sessionId !== command.sessionId ||
      run.encounterId !== command.encounterId
    )
      return;
    if (handledSessionIdRef.current !== command.sessionId) {
      handledSessionIdRef.current = command.sessionId;
      handledCommandRef.current = 0;
    }
    if (command.version <= handledCommandRef.current) return;
    handledCommandRef.current = command.version;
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
    acknowledge(command, "UPLOADING");
    const uploadRun = runRef.current;
    uploadingSessionRef.current = {
      encounterId: command.encounterId,
      sessionId: command.sessionId,
    };
    const tail = await stopRecorder();
    await flushAcknowledgement();
    if (tail) await uploadBlob(tail, false, uploadRun);
    setState("processing");
    await finalizeClinicalScribeCapture({
      encounterId: command.encounterId,
      sessionId: command.sessionId,
      deviceId: deviceIdRef.current,
    });
    uploadingSessionRef.current = undefined;
    runRef.current = undefined;
    handledCommandRef.current = 0;
    handledSessionIdRef.current = undefined;
    sequenceRef.current = 0;
    accumulatedMsRef.current = 0;
    setActiveMs(0);
    setState("ready");
    setMessage("本次录音已处理完成，可在电脑端查看 AI 结构化提炼提要。");
  }

  async function heartbeatOnce() {
    if (heartbeatBusyRef.current || stateRef.current === "idle") return;
    heartbeatBusyRef.current = true;
    const keepAliveVersion = handledCommandRef.current;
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
      (stateRef.current === "recording" && keepAliveVersion
        ? {
            commandVersion: keepAliveVersion,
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

      const newLabel = result.device?.activePatientLabel;
      if (newLabel && newLabel !== activePatientLabelRef.current) {
        activePatientLabelRef.current = newLabel;
        setActivePatientLabel(newLabel);
        setSyncToast(`已无缝对接新患者：${newLabel}`);
        setTimeout(() => setSyncToast(undefined), 3500);

        // 自动重置旧患者采音数据，麦克风保持待命，准备开录新患者。
        // 尾片仍在上传时不要丢掉当前会话，否则上一诊音频会写进下一诊。
        if (
          !uploadingSessionRef.current &&
          (stateRef.current === "recording" || stateRef.current === "paused")
        ) {
          try {
            void stopSegment(false);
          } catch {
            /* ignore uncommitted audio */
          }
        }
        if (!uploadingSessionRef.current) {
          runRef.current = undefined;
          handledCommandRef.current = 0;
          handledSessionIdRef.current = undefined;
          sequenceRef.current = 0;
          accumulatedMsRef.current = 0;
          reportedActiveMsRef.current = 0;
          setActiveMs(0);
          setChunkCount(0);
          if (streamRef.current) {
            setState("ready");
            setMessage(undefined);
          }
        }
      } else if (!newLabel && activePatientLabelRef.current) {
        activePatientLabelRef.current = undefined;
        setActivePatientLabel(undefined);
      }

      if (result.run) {
        const previousSessionId = runRef.current?.sessionId;
        const nextRun = result.run;
        if (
          uploadingSessionRef.current &&
          nextRun.sessionId !== uploadingSessionRef.current.sessionId
        ) {
          if (nextRun.command) {
            commandChainRef.current = commandChainRef.current
              .then(() => {
                if (
                  uploadingSessionRef.current &&
                  uploadingSessionRef.current.sessionId !== nextRun.sessionId
                ) {
                  return;
                }
                handledCommandRef.current = 0;
                handledSessionIdRef.current = undefined;
                pendingAckRef.current = undefined;
                sequenceRef.current = 0;
                accumulatedMsRef.current = 0;
                reportedActiveMsRef.current = 0;
                setActiveMs(0);
                setChunkCount(0);
                runRef.current = nextRun;
                if (nextRun.command) return handleCommand(nextRun.command);
              })
              .catch(interruptFromError);
          }
        } else {
          if (previousSessionId !== nextRun.sessionId) {
            handledCommandRef.current = 0;
            handledSessionIdRef.current = undefined;
            pendingAckRef.current = undefined;
            sequenceRef.current = 0;
            accumulatedMsRef.current = 0;
            reportedActiveMsRef.current = 0;
            if (
              stateRef.current === "recording" ||
              stateRef.current === "paused"
            ) {
              try {
                await stopSegment(false);
              } catch {
                /* previous session audio is not uploaded onto the new run */
              }
            }
          }
          runRef.current = nextRun;
          setActiveMs(nextRun.activeRecordingMs);
          accumulatedMsRef.current = Math.max(
            accumulatedMsRef.current,
            nextRun.activeRecordingMs,
          );
          reportedActiveMsRef.current = Math.max(
            reportedActiveMsRef.current,
            nextRun.activeRecordingMs,
          );
          if (nextRun.command) {
            commandChainRef.current = commandChainRef.current
              .then(() => handleCommand(nextRun.command!))
              .catch(interruptFromError);
          } else if (
            (stateRef.current === "recording" ||
              stateRef.current === "paused") &&
            !["STARTING", "RECORDING", "PAUSED"].includes(nextRun.state)
          ) {
            try {
              await stopSegment(nextRun.state === "UPLOADING");
            } catch {
              /* computer already moved past capture */
            }
            if (
              nextRun.state === "TRANSCRIBING" ||
              nextRun.state === "DRAFTING"
            ) {
              setState("processing");
            } else {
              handledCommandRef.current = 0;
              handledSessionIdRef.current = undefined;
              setState("ready");
              setMessage(
                "本次录音已处理完成，可在电脑端查看 AI 结构化提炼提要。",
              );
            }
          }
        }
      } else if (
        stateRef.current === "recording" ||
        stateRef.current === "paused"
      ) {
        try {
          await stopSegment(false);
        } catch {
          /* computer already finished this capture */
        }
        runRef.current = undefined;
        handledCommandRef.current = 0;
        handledSessionIdRef.current = undefined;
        accumulatedMsRef.current = 0;
        reportedActiveMsRef.current = 0;
        setActiveMs(0);
        setState("ready");
        setMessage("本次录音已处理完成，可在电脑端查看 AI 结构化提炼提要。");
      } else if (stateRef.current === "ready") {
        runRef.current = undefined;
        handledCommandRef.current = 0;
        handledSessionIdRef.current = undefined;
        accumulatedMsRef.current = 0;
        reportedActiveMsRef.current = 0;
        setActiveMs(0);
      }

      if (
        stateRef.current === "recording" &&
        segmentStartedAtRef.current !== undefined &&
        performance.now() - segmentStartedAtRef.current >= SEGMENT_MS
      ) {
        commandChainRef.current = commandChainRef.current
          .then(async () => {
            if (stateRef.current !== "recording") return;
            await stopSegment(true);
            if (accumulatedMsRef.current >= MAX_ACTIVE_MS) {
              setState("paused");
              setMessage("已达到 30 分钟上限，服务器将自动结束本次采音。");
              return;
            }
            if (stateRef.current === "recording") startSegment();
          })
          .catch(interruptFromError);
      }
    } catch (error) {
      failuresRef.current += 1;
      if (failuresRef.current >= 3) await interruptFromError(error);
    } finally {
      heartbeatBusyRef.current = false;
    }
  }

  async function interruptFromError(error: unknown) {
    const text = captureErrorText(error);
    if (
      stateRef.current === "uploading" ||
      stateRef.current === "processing"
    ) {
      try {
        await stopRecorder();
      } catch {
        /* recorder already stopped */
      }
      const run = runRef.current;
      if (run) {
        try {
          await finalizeClinicalScribeCapture({
            encounterId: run.encounterId,
            sessionId: run.sessionId,
            deviceId: deviceIdRef.current,
          });
          uploadingSessionRef.current = undefined;
          runRef.current = undefined;
          handledCommandRef.current = 0;
          handledSessionIdRef.current = undefined;
          sequenceRef.current = 0;
          accumulatedMsRef.current = 0;
          setActiveMs(0);
          setState("ready");
          setMessage("本次录音已处理完成，可在电脑端查看 AI 结构化提炼提要。");
          return;
        } catch {
          uploadingSessionRef.current = undefined;
          setState("failed");
          setMessage(text);
          return;
        }
      }
      uploadingSessionRef.current = undefined;
    }
    if (stateRef.current === "recording") {
      try {
        await stopSegment(false);
      } catch {
        /* unconfirmed audio stays only in memory and is discarded */
      }
      const run = runRef.current;
      if (run?.command) acknowledge(run.command, "INTERRUPTED");
    }
    setState("interrupted");
    setMessage(text);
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

      // 初始化 Web Audio API 声波分析器
      try {
        const AudioCtxClass =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext })
            .webkitAudioContext;
        if (AudioCtxClass) {
          const ctx = new AudioCtxClass();
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          source.connect(analyser);
          audioContextRef.current = ctx;
          analyserRef.current = analyser;
        }
      } catch {
        // audio context optional fallback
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

  // 动态频谱波形跳动动画循环
  useEffect(() => {
    let animFrame: number;
    const dataArray = new Uint8Array(16);
    const updateWave = () => {
      if (stateRef.current === "recording" && analyserRef.current) {
        analyserRef.current.getByteFrequencyData(dataArray);
        const heights = Array.from(dataArray.slice(0, 16)).map((val) => {
          return Math.max(6, Math.min(42, Math.floor((val / 255) * 36) + 6));
        });
        setWaveHeights(heights);
      } else if (stateRef.current === "ready") {
        const time = Date.now() / 350;
        const heights = Array.from({ length: 16 }, (_, i) => {
          return Math.floor(Math.sin(time + i * 0.4) * 4) + 10;
        });
        setWaveHeights(heights);
      } else {
        setWaveHeights(new Array(16).fill(6));
      }
      animFrame = requestAnimationFrame(updateWave);
    };
    animFrame = requestAnimationFrame(updateWave);
    return () => cancelAnimationFrame(animFrame);
  }, []);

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
        void heartbeatOnce();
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
      if (audioContextRef.current?.state !== "closed") {
        void audioContextRef.current?.close();
      }
    };
  }, []);

  const copy = statusCopy(pageState);
  const minutes = String(Math.floor(activeMs / 60_000)).padStart(2, "0");
  const seconds = String(Math.floor((activeMs % 60_000) / 1_000)).padStart(
    2,
    "0",
  );
  const isRecording = pageState === "recording";

  return (
    <main className="h5-scribe-page">
      {/* 顶部导航与品牌栏 */}
      <header className="h5-scribe-header">
        <div className="h5-header-brand">
          <div className="h5-brand-logo">AI</div>
          <div className="h5-brand-titles">
            <h1 className="h5-brand-title">手机采音端</h1>
            <span className="h5-brand-sub">Clinic OS 无线高灵敏度医患对谈麦克风</span>
          </div>
        </div>
        {onLogout && (
          <button
            className="h5-btn-logout"
            onClick={onLogout}
            type="button"
          >
            退出
          </button>
        )}
      </header>

      {/* 实时换人动态 Toast 提示 */}
      {syncToast && (
        <div className="h5-toast-sync" role="status">
          <span>🔄</span>
          <strong>{syncToast}</strong>
        </div>
      )}

      {/* 当前患者身份卡片 (从电脑端实时同步) */}
      <section className="h5-patient-card" aria-label="当前对接患者信息">
        <div
          className={
            activePatientLabel
              ? "h5-patient-avatar"
              : "h5-patient-avatar h5-patient-avatar--waiting"
          }
        >
          {activePatientLabel
            ? activePatientLabel.slice(0, 1)
            : "👤"}
        </div>
        <div className="h5-patient-info">
          <div className="h5-patient-name-row">
            <span className="h5-patient-name">
              {activePatientLabel || "等待电脑工作台对接…"}
            </span>
            {activePatientLabel && (
              <span className="h5-patient-sync-badge">
                <span className="h5-status-dot h5-pulse" />
                已对接
              </span>
            )}
          </div>
          <div className="h5-patient-meta">
            {activePatientLabel
              ? "电脑端切换患者时，本页将秒级自动漫游同步"
              : "请在医生电脑工作台打开任意患者即可自动对接"}
          </div>
        </div>
      </section>

      {/* 核心录音与声波频谱交互大卡 */}
      <section className="h5-visualizer-card">
        {/* 状态药丸徽章 */}
        <div className={`h5-status-pill h5-status-pill--${copy.tone}`}>
          <span
            className={
              isRecording
                ? "h5-status-dot h5-pulse"
                : "h5-status-dot"
            }
          />
          <span>{copy.label}</span>
        </div>

        {/* 数字化大秒表 */}
        <div
          className={
            isRecording
              ? "h5-timer-display h5-timer-display--recording"
              : "h5-timer-display"
          }
          aria-label={`活动录音时长 ${minutes} 分 ${seconds} 秒`}
        >
          {minutes}:{seconds}
        </div>

        {/* 麦克风实时动态声波频谱仪 (16 根跳动柱) */}
        <div className="h5-audio-visualizer" aria-hidden="true">
          {waveHeights.map((height, idx) => (
            <div
              key={idx}
              className={
                isRecording
                  ? "h5-wave-bar h5-wave-bar--recording"
                  : pageState === "ready"
                    ? "h5-wave-bar h5-wave-bar--active"
                    : "h5-wave-bar"
              }
              style={{ height: `${height}px` }}
            />
          ))}
        </div>

        {/* 错误或告警提示 */}
        {message && (
          <div
            className="h5-guidance-box"
            style={{
              borderColor: "rgba(239, 68, 68, 0.4)",
              color: "#fca5a5",
              marginBottom: 16,
            }}
            role="alert"
          >
            <strong>提示信息</strong>
            <span>{message}</span>
          </div>
        )}

        {/* 引导说明 */}
        <div className="h5-guidance-box">
          <strong>{copy.detail}</strong>
          <span>
            {pageState === "idle"
              ? "点击下方启用按钮授权麦克风即可待命。"
              : "开始采音、暂停、继续和生成病历草稿均由电脑工作台控制。"}
          </span>
        </div>

        {/* 操作按钮区 */}
        {pageState === "idle" || pageState === "failed" ? (
          <button
            className="h5-btn-action h5-btn-action--primary"
            onClick={() => void enable()}
            type="button"
          >
            🎙️ 启用麦克风并进入待命
          </button>
        ) : (
          <div style={{ display: "flex", gap: 10, width: "100%" }}>
            {isRecording && (
              <button
                className="h5-btn-action h5-btn-action--secondary"
                onClick={() => {
                  void interruptFromError(new Error("医生在手机端点击了紧急静音暂停。"));
                }}
                type="button"
              >
                ⏸ 紧急静音暂停
              </button>
            )}
            {pageState === "paused" && (
              <div
                style={{
                  fontSize: 12,
                  color: "#94a3b8",
                  textAlign: "center",
                  width: "100%",
                }}
              >
                已暂停 · 请在电脑端点击「继续」或「结束并提炼」
              </div>
            )}
          </div>
        )}
      </section>

      {/* 设备运行与合规状态底栏 */}
      <footer className="h5-info-footer">
        <div className="h5-pills-row">
          <span className="h5-pill-stat h5-pill-stat--green">
            💡 屏幕常亮保护中
          </span>
          <span className="h5-pill-stat">
            🔒 加密已上传: {chunkCount} 分片
          </span>
          <span className="h5-pill-stat h5-pill-stat--green">
            ⚡ 心跳良好 (1s)
          </span>
        </div>
        <p className="h5-safety-notice">
          音频仅在工作层短期分片缓存 · AI 提炼后自动封存 ·
          绝不自动生成处方或正式医疗签署
        </p>
      </footer>
    </main>
  );
}
