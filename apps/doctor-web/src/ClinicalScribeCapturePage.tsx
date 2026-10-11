import { useEffect, useRef, useState } from "react";
import {
  armClinicalScribeCaptureDevice,
  finalizeClinicalScribeCapture,
  heartbeatClinicalScribeCaptureDevice,
  maskPatientLabel,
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
  | "processing-failed"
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
    "processing-failed": {
      label: "提炼暂不可用",
      detail: "本段录音已结束。请在电脑端重试提炼，手工病历可继续。",
      tone: "warning",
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
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [heartbeatHealthy, setHeartbeatHealthy] = useState(false);
  const [microphoneEnabled, setMicrophoneEnabled] = useState(false);
  const [message, setMessage] = useState<string>();
  const [activeMs, setActiveMs] = useState(0);
  const [activePatientLabel, setActivePatientLabel] = useState<string>();
  const [syncToast, setSyncToast] = useState<string>();
  const [chunkCount, setChunkCount] = useState(0);
  const [waveHeights, setWaveHeights] = useState<number[]>(() =>
    new Array(16).fill(8),
  );

  const captureEpochRef = useRef(0);
  const activeEncounterRef = useRef<string | undefined>(undefined);
  const activePatientLabelRef = useRef<string | undefined>(undefined);
  const deviceIdRef = useRef(deviceId());
  const streamRef = useRef<MediaStream | undefined>(undefined);
  const microphoneRequestRef = useRef(0);
  const microphoneFlightRef = useRef<number | undefined>(undefined);
  const audioContextRef = useRef<AudioContext | undefined>(undefined);
  const analyserRef = useRef<AnalyserNode | undefined>(undefined);
  const wakeLockRef = useRef<{ release(): Promise<void> } | undefined>(
    undefined,
  );
  const recorderRef = useRef<MediaRecorder | undefined>(undefined);
  const stoppingSegmentsRef = useRef(new Set<Promise<Blob>>());
  const segmentPartsRef = useRef<Blob[]>([]);
  const segmentTimerRef = useRef<number | undefined>(undefined);
  const segmentStartedAtRef = useRef<number | undefined>(undefined);
  const accumulatedMsRef = useRef(0);
  const uploadedAudioMsRef = useRef(0);
  const reportedActiveMsRef = useRef(0);
  const sequenceRef = useRef(0);
  const runRef = useRef<CaptureRunView | undefined>(undefined);
  const stateRef = useRef<PageState>("idle");
  const handledCommandRef = useRef(0);
  const failuresRef = useRef(0);
  const heartbeatBusyRef = useRef(false);
  const lastSuccessfulHeartbeatRef = useRef<number | undefined>(undefined);
  const presenceReadyRef = useRef(false);
  const presenceFlightRef = useRef<Promise<void> | undefined>(undefined);
  const mountedRef = useRef(false);
  const heartbeatFlightRef = useRef<Promise<void> | undefined>(undefined);
  const commandChainRef = useRef(Promise.resolve());
  const uploadFailureRef = useRef<unknown>(undefined);
  const pendingAckRef = useRef<
    | {
        sessionId: string;
        encounterId: string;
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
      setWakeLockActive(true);
    } catch {
      // Screen wake lock is progressive enhancement
    }
  }

  async function stopSegment(upload: boolean): Promise<void> {
    window.clearTimeout(segmentTimerRef.current);
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === "inactive") return;
    const run = runRef.current;
    const epoch = captureEpochRef.current;
    const sequence = sequenceRef.current;
    const parts = segmentPartsRef.current;
    // Detach this segment before stop events; the next recorder owns another buffer.
    recorderRef.current = undefined;
    if (segmentStartedAtRef.current !== undefined) {
      accumulatedMsRef.current = Math.min(
        MAX_ACTIVE_MS,
        Math.max(
          reportedActiveMsRef.current,
          accumulatedMsRef.current +
            Math.floor(performance.now() - segmentStartedAtRef.current),
        ),
      );
      reportedActiveMsRef.current = accumulatedMsRef.current;
    }
    segmentStartedAtRef.current = undefined;
    segmentPartsRef.current = [];
    const stopped = new Promise<Blob>((resolve) => {
      recorder.addEventListener(
        "stop",
        () => resolve(new Blob(parts, { type: recorder.mimeType })),
        { once: true },
      );
      recorder.stop();
    });
    stoppingSegmentsRef.current.add(stopped);
    const blob = await stopped.finally(() =>
      stoppingSegmentsRef.current.delete(stopped),
    );
    if (!upload) return;
    if (!run) throw new Error("采音会话已丢失，请在电脑端结束并改用手工病历。");
    if (!captureIsCurrent(epoch, run)) return;
    try {
      if (blob.size === 0)
        throw new Error(
          "手机未产生可用音频，未开始提炼；请继续手工病历并核对麦克风采音。",
        );
      const wav = await convertBrowserAudioToWav(blob);
      if (!captureIsCurrent(epoch, run)) return;
      if (wav.blob.size > 1_048_576)
        throw new Error("录音分片超过 1MiB 安全上限。");
      const contentSha256 = await sha256(wav.blob);
      if (!captureIsCurrent(epoch, run)) return;
      await uploadClinicalScribeAudioChunk({
        encounterId: run.encounterId,
        sessionId: run.sessionId,
        deviceId: deviceIdRef.current,
        sequence,
        durationMs: wav.durationMs,
        contentSha256,
        blob: wav.blob,
      });
      if (!captureIsCurrent(epoch, run)) return;
      setChunkCount((prev) => prev + 1);
      sequenceRef.current += 1;
      uploadedAudioMsRef.current += wav.durationMs;
      accumulatedMsRef.current = Math.min(
        MAX_ACTIVE_MS,
        Math.max(
          reportedActiveMsRef.current,
          accumulatedMsRef.current,
          uploadedAudioMsRef.current,
        ),
      );
      setActiveMs(accumulatedMsRef.current);
    } catch (error) {
      if (captureIsCurrent(epoch, run)) uploadFailureRef.current = error;
      throw error;
    }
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
    const parts: Blob[] = [];
    const epoch = captureEpochRef.current;
    segmentPartsRef.current = parts;
    recorder.addEventListener("dataavailable", (event) => {
      if (event.data.size > 0) parts.push(event.data);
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
            if (
              stateRef.current !== "recording" ||
              epoch !== captureEpochRef.current
            )
              return;
            await stopSegment(true);
            if (
              stateRef.current !== "recording" ||
              epoch !== captureEpochRef.current
            )
              return;
            if (accumulatedMsRef.current >= MAX_ACTIVE_MS) {
              setState("paused");
              setMessage("已达到 30 分钟上限，服务器将自动结束本次采音。");
              const run = runRef.current;
              if (run) {
                pendingAckRef.current = {
                  sessionId: run.sessionId,
                  encounterId: run.encounterId,
                  commandVersion: run.commandVersion,
                  state: "RECORDING",
                  activeRecordingMs: MAX_ACTIVE_MS,
                };
              }
              return;
            }
            startSegment();
          })
          .catch((error) => {
            if (epoch === captureEpochRef.current)
              return interruptFromError(error);
          });
      },
      Math.min(SEGMENT_MS, remainingMs),
    );
  }

  function acknowledge(
    command: CaptureCommandView,
    state: NonNullable<typeof pendingAckRef.current>["state"],
  ) {
    pendingAckRef.current = {
      sessionId: command.sessionId,
      encounterId: command.encounterId,
      commandVersion: command.version,
      state,
      activeRecordingMs: accumulatedMsRef.current,
    };
  }

  async function handleCommand(
    command: CaptureCommandView,
    earlierCommands: Promise<void> = Promise.resolve(),
  ) {
    if (command.version <= handledCommandRef.current) return;
    const epoch = captureEpochRef.current;
    const run = runRef.current;
    if (
      !run ||
      run.sessionId !== command.sessionId ||
      run.encounterId !== command.encounterId
    )
      return;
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
      const segment = stopSegment(true).then(
        () => ({ ok: true as const }),
        (error: unknown) => ({ ok: false as const, error }),
      );
      await Promise.all([...stoppingSegmentsRef.current]);
      if (!captureIsCurrent(epoch, run)) return;
      if (handledCommandRef.current === command.version) {
        setState("paused");
        acknowledge(command, "PAUSED");
      }
      // A newer STOP owns the state, but must still await this segment.
      const result = await segment;
      if (!result.ok) throw result.error;
      return;
    }
    if (command.action === "WITHDRAW_CONSENT") {
      await stopSegment(false);
      if (!captureIsCurrent(epoch, run)) return;
      setState("paused");
      acknowledge(command, "CONSENT_WITHDRAWN");
      setMessage("录音同意已撤回。未上传内容已丢弃，电脑端仍可手工记录。");
      return;
    }
    setState("uploading");
    const tail = stopSegment(true).then(
      () => ({ ok: true as const }),
      (error: unknown) => ({ ok: false as const, error }),
    );
    // Confirm the physical stop first. Conversion and transport can take
    // longer than the command watchdog; they are not a stop acknowledgement.
    await Promise.all([...stoppingSegmentsRef.current]);
    if (!captureIsCurrent(epoch, run)) return;
    acknowledge(command, "UPLOADING");
    await heartbeatOnce();
    if (!captureIsCurrent(epoch, run)) return;
    if (pendingAckRef.current) await heartbeatOnce();
    if (!captureIsCurrent(epoch, run)) return;
    if (pendingAckRef.current)
      throw new Error("手机停止确认尚未送达，未开始提炼；请在电脑端重试。");
    const [, uploaded] = await Promise.all([earlierCommands, tail]);
    if (!captureIsCurrent(epoch, run)) return;
    if (!uploaded.ok) throw uploaded.error;
    if (uploadFailureRef.current) throw uploadFailureRef.current;
    if (sequenceRef.current === 0)
      throw new Error(
        "手机未上传任何音频，未开始提炼；请继续手工病历并核对采音与网络。",
      );
    setState("processing");
    await finalizeClinicalScribeCapture({
      encounterId: command.encounterId,
      sessionId: command.sessionId,
      deviceId: deviceIdRef.current,
    });
    if (!captureIsCurrent(epoch, run)) return;
    await resetCapture();
    setState("ready");
    setMessage("本次录音已处理完成，可在电脑端查看 AI 结构化提炼提要。");
  }

  function captureIsCurrent(epoch: number, run: CaptureRunView): boolean {
    return (
      epoch === captureEpochRef.current &&
      runRef.current?.sessionId === run.sessionId &&
      runRef.current?.encounterId === run.encounterId
    );
  }

  async function resetCapture() {
    captureEpochRef.current += 1;
    // Old finalization retains its original identity/epoch, but cannot hold the next explicit START hostage.
    commandChainRef.current = Promise.resolve();
    // Invalidate first; in-flight uploads/finalize keep their original identity and cannot mutate the next run.
    runRef.current = undefined;
    pendingAckRef.current = undefined;
    handledCommandRef.current = 0;
    sequenceRef.current = 0;
    accumulatedMsRef.current = 0;
    reportedActiveMsRef.current = 0;
    uploadedAudioMsRef.current = 0;
    uploadFailureRef.current = undefined;
    setActiveMs(0);
    setChunkCount(0);
    if (streamRef.current) setState("ready");
    await stopSegment(false);
    await Promise.allSettled([...stoppingSegmentsRef.current]);
  }

  function heartbeatOnce(): Promise<void> {
    if (heartbeatFlightRef.current) return heartbeatFlightRef.current;
    const work = performHeartbeat().finally(() => {
      heartbeatFlightRef.current = undefined;
    });
    heartbeatFlightRef.current = work;
    return work;
  }

  async function performHeartbeat() {
    if (heartbeatBusyRef.current || !presenceReadyRef.current) return;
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
            sessionId: runRef.current!.sessionId,
            encounterId: runRef.current!.encounterId,
            commandVersion,
            state: "RECORDING" as const,
            activeRecordingMs: liveActiveMs,
          }
        : undefined);
    const controller = new AbortController();
    let deadline: number | undefined;
    try {
      const result = await Promise.race([
        heartbeatClinicalScribeCaptureDevice({
          signal: controller.signal,
          deviceId: deviceIdRef.current,
          microphoneReady:
            document.visibilityState === "visible" &&
            Boolean(
              streamRef.current
                ?.getAudioTracks()
                .some((track) => track.readyState === "live" && track.enabled),
            ),
          ...(acknowledgement ? { acknowledgement } : {}),
        }),
        new Promise<never>((_, reject) => {
          deadline = window.setTimeout(() => {
            controller.abort();
            reject(new Error("手机心跳超时，请重新连接并核对麦克风。"));
          }, 5_000);
        }),
      ]);
      if (!mountedRef.current) return;
      failuresRef.current = 0;
      lastSuccessfulHeartbeatRef.current = performance.now();
      setHeartbeatHealthy(true);
      if (pendingAckRef.current === acknowledgement)
        pendingAckRef.current = undefined;

      const nextEncounter = result.device.bindingVersion
        ? result.device.activeEncounterId
        : (result.device.activeEncounterId ?? result.run?.encounterId);
      const bindingChanged = nextEncounter !== activeEncounterRef.current;
      const sessionChanged =
        result.run && result.run.sessionId !== runRef.current?.sessionId;
      if (bindingChanged || sessionChanged) await resetCapture();
      if (!result.run && runRef.current) await resetCapture();
      if (
        !result.run &&
        result.device.state === "READY" &&
        stateRef.current !== "failed"
      ) {
        setState("ready");
        setMessage(undefined);
      }
      if (
        result.device.state === "READY" &&
        result.run &&
        ["DRAFT_READY", "CONSENT_WITHDRAWN"].includes(result.run.state) &&
        ["interrupted", "processing", "uploading"].includes(stateRef.current)
      ) {
        await resetCapture();
        setState("ready");
        setMessage(undefined);
      }
      activeEncounterRef.current = nextEncounter;
      const newLabel = result.device.activePatientLabel
        ? maskPatientLabel(result.device.activePatientLabel)
        : undefined;
      if (newLabel !== activePatientLabelRef.current) {
        activePatientLabelRef.current = newLabel;
        setActivePatientLabel(newLabel);
      }
      if (bindingChanged) {
        setSyncToast(
          newLabel
            ? `已自动切换对接：${newLabel}`
            : "当前对接已解除，录音已停止",
        );
        setTimeout(() => setSyncToast(undefined), 3500);
        setMessage(undefined);
      }
      // Commands from an earlier encounter never restart recording, including a stale heartbeat response.
      if (
        result.run &&
        result.run.encounterId === nextEncounter &&
        result.run.failureCode !== "CAPTURE_ENCOUNTER_CHANGED"
      ) {
        runRef.current = result.run;
        setActiveMs(result.run.activeRecordingMs);
        // Server progress includes this live segment; do not add it again
        // to the segment's starting baseline on the next heartbeat.
        if (
          stateRef.current !== "recording" ||
          segmentStartedAtRef.current === undefined
        ) {
          accumulatedMsRef.current = Math.max(
            accumulatedMsRef.current,
            result.run.activeRecordingMs,
          );
        }
        reportedActiveMsRef.current = Math.max(
          reportedActiveMsRef.current,
          result.run.activeRecordingMs,
        );
        if (
          result.run.state === "INTERRUPTED" &&
          !result.run.command &&
          stateRef.current === "recording"
        ) {
          await interruptFromError(
            new Error("电脑端已中断本次录音，请核对后明确继续或结束。"),
          );
        }
        if (
          result.run.command &&
          (result.run.state !== "INTERRUPTED" ||
            ["RESUME", "PAUSE", "STOP", "WITHDRAW_CONSENT"].includes(
              result.run.command.action,
            ))
        ) {
          const command = result.run.command;
          const onCommandError = (error: unknown) => {
            if (
              runRef.current?.sessionId === result.run!.sessionId &&
              handledCommandRef.current === command.version
            ) {
              if (
                command.action === "STOP" &&
                stateRef.current === "processing"
              ) {
                // Physical STOP has already been acknowledged. A provider failure
                // must not overwrite the server's retryable processing stage.
                setState("processing-failed");
                setMessage(
                  error instanceof Error
                    ? error.message
                    : "提炼暂不可用，请在电脑端重试；手工病历可继续。",
                );
                return;
              }
              if (command.action === "STOP") acknowledge(command, "FAILED");
              return interruptFromError(error);
            }
          };
          // A STOP must not queue behind an earlier segment's conversion or
          // upload. It still drains that earlier work before finalization.
          if (command.action === "STOP") {
            if (command.version > handledCommandRef.current) {
              const earlier = commandChainRef.current;
              commandChainRef.current = handleCommand(command, earlier).catch(
                onCommandError,
              );
            }
          } else {
            commandChainRef.current = commandChainRef.current
              .then(() => handleCommand(command))
              .catch(onCommandError);
          }
        }
      }
    } catch (error) {
      setHeartbeatHealthy(false);
      failuresRef.current += 1;
      if (failuresRef.current >= 3) await interruptFromError(error);
    } finally {
      window.clearTimeout(deadline);
      heartbeatBusyRef.current = false;
    }
  }

  async function interruptFromError(error: unknown) {
    const epoch = captureEpochRef.current;
    if (stateRef.current === "recording") {
      try {
        await stopSegment(true);
      } catch {
        /* unconfirmed audio stays only in memory and is discarded */
      }
      if (epoch !== captureEpochRef.current) return;
      const run = runRef.current;
      if (run && handledCommandRef.current)
        pendingAckRef.current = {
          sessionId: run.sessionId,
          encounterId: run.encounterId,
          commandVersion: handledCommandRef.current,
          state: "INTERRUPTED",
          activeRecordingMs: accumulatedMsRef.current,
        };
    }
    if (epoch !== captureEpochRef.current) return;
    setState("interrupted");
    setMessage(
      error instanceof Error
        ? error.message
        : "连接中断，已在本地暂停。请在电脑端明确继续或结束。",
    );
  }

  function captureIsActive(): boolean {
    return ["recording", "paused", "uploading", "processing"].includes(
      stateRef.current,
    );
  }

  async function enable() {
    if (!mountedRef.current || microphoneFlightRef.current !== undefined)
      return;
    if (
      ["recording", "paused", "uploading", "processing"].includes(
        stateRef.current,
      )
    ) {
      setMessage(
        "当前采音尚未结束，请在电脑端停止或等待安全中断后再重新连接。",
      );
      return;
    }
    const request = ++microphoneRequestRef.current;
    microphoneFlightRef.current = request;
    const previousStream = streamRef.current;
    const isCurrentRequest = () =>
      mountedRef.current && request === microphoneRequestRef.current;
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
      // Permission can resolve after START or navigation. Device readiness is
      // independent of an idle Encounter binding; protect the current capture.
      if (
        !isCurrentRequest() ||
        streamRef.current !== previousStream ||
        captureIsActive()
      ) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      if (previousStream !== stream)
        previousStream?.getTracks().forEach((track) => track.stop());
      const previousAudioContext = audioContextRef.current;
      audioContextRef.current = undefined;
      analyserRef.current = undefined;
      if (previousAudioContext && previousAudioContext.state !== "closed")
        void previousAudioContext.close().catch(() => {});
      setMicrophoneEnabled(true);
      setState("ready");
      for (const track of stream.getAudioTracks()) {
        track.addEventListener("ended", () => {
          if (streamRef.current !== stream) return;
          setMicrophoneEnabled(false);
          void interruptFromError(new Error("麦克风采音能力已失效。"));
        });
      }

      // 可选开启 Web Audio 实时声波可视化
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext })
            .webkitAudioContext;
        if (AudioCtx) {
          const audioCtx = new AudioCtx();
          const analyser = audioCtx.createAnalyser();
          analyser.fftSize = 64;
          const source = audioCtx.createMediaStreamSource(stream);
          source.connect(analyser);
          audioContextRef.current = audioCtx;
          analyserRef.current = analyser;
        }
      } catch {
        // Web Audio 可视化非致命阻断
      }

      await requestWakeLock();
      await registerPresence();
      await heartbeatOnce();
    } catch (error) {
      if (!isCurrentRequest() || captureIsActive()) return;
      setState("failed");
      setMessage(error instanceof Error ? error.message : "无法启用麦克风。");
    } finally {
      if (microphoneFlightRef.current === request)
        microphoneFlightRef.current = undefined;
    }
  }

  function registerPresence(): Promise<void> {
    if (presenceReadyRef.current) return Promise.resolve();
    if (presenceFlightRef.current) return presenceFlightRef.current;
    presenceFlightRef.current = armClinicalScribeCaptureDevice(
      deviceIdRef.current,
    )
      .then((armed) => {
        if (!mountedRef.current) return;
        presenceReadyRef.current = true;
        setState(armed.state === "BUSY" ? "interrupted" : "ready");
      })
      .finally(() => {
        presenceFlightRef.current = undefined;
      });
    return presenceFlightRef.current;
  }

  // 声波频谱仪动态动画帧
  useEffect(() => {
    mountedRef.current = true;
    void registerPresence()
      .then(() => heartbeatOnce())
      .catch((error: unknown) => {
        if (mountedRef.current) {
          setState("failed");
          setMessage(
            error instanceof Error ? error.message : "设备连接未完成，请重试。",
          );
        }
      });
    let animFrame: number;
    const updateWave = () => {
      if (analyserRef.current && stateRef.current === "recording") {
        const buffer = new Uint8Array(analyserRef.current.frequencyBinCount);
        analyserRef.current.getByteFrequencyData(buffer);
        const heights = Array.from({ length: 16 }, (_, i) => {
          const val = buffer[i * 2] || 0;
          return Math.max(6, Math.min(42, Math.floor((val / 255) * 36) + 6));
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
    const timer = window.setInterval(() => {
      const lastSuccess = lastSuccessfulHeartbeatRef.current;
      if (
        lastSuccess !== undefined &&
        performance.now() - lastSuccess >= 10_000
      ) {
        setHeartbeatHealthy(false);
        if (["ready", "recording", "paused"].includes(stateRef.current))
          void interruptFromError(
            new Error("手机连接已过期，请重新连接；录音不会自动恢复。"),
          );
      }
      void heartbeatOnce();
    }, 1_000);
    const onVisibility = () => {
      if (document.visibilityState === "hidden") setWakeLockActive(false);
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
      mountedRef.current = false;
      microphoneRequestRef.current += 1;
      microphoneFlightRef.current = undefined;
      captureEpochRef.current += 1;
      window.clearInterval(timer);
      window.clearTimeout(segmentTimerRef.current);
      document.removeEventListener("visibilitychange", onVisibility);
      if (recorderRef.current?.state !== "inactive")
        recorderRef.current?.stop();
      streamRef.current?.getTracks().forEach((track) => track.stop());
      void wakeLockRef.current?.release();
      if (
        audioContextRef.current &&
        audioContextRef.current.state !== "closed"
      ) {
        void audioContextRef.current.close().catch(() => {});
      }
    };
  }, []);

  const copy = statusCopy(pageState);
  if (pageState === "ready" && !heartbeatHealthy) {
    copy.label = "连接中断";
    copy.detail = "尚未取得有效设备心跳，请重新连接；不会自动录音。";
    copy.tone = "danger";
  }
  if (pageState === "ready" && heartbeatHealthy && !microphoneEnabled)
    copy.detail = "设备已在线。首次使用请启用麦克风；录音由电脑端明确开始。";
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
            <span className="h5-brand-sub">
              Clinic OS · 无线高灵敏度医患对谈麦克风
            </span>
          </div>
        </div>
        {onLogout && (
          <button className="h5-btn-logout" onClick={onLogout} type="button">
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

      {/* 当前患者身份卡片 (从电脑端实时漫游同步，脱敏展示) */}
      <section className="h5-patient-card" aria-label="当前对接患者信息">
        <div
          className={
            activePatientLabel
              ? "h5-patient-avatar"
              : "h5-patient-avatar h5-patient-avatar--waiting"
          }
        >
          {activePatientLabel ? activePatientLabel.slice(0, 1) : "👤"}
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
        <div className={`h5-status-pill h5-status-pill--${pageState}`}>
          <span
            className={isRecording ? "h5-status-dot h5-pulse" : "h5-status-dot"}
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
                  : "h5-wave-bar"
              }
              style={{ height: `${height}px` }}
            />
          ))}
        </div>

        {/* 引导说明 */}
        <div className="h5-guidance-box">
          <strong>{copy.detail}</strong>
          <span>
            {pageState === "idle"
              ? "点击下方启用按钮授权麦克风即可待命。"
              : "开始采音、暂停、继续和生成病历草稿均由电脑工作台控制。"}
          </span>
        </div>

        {activeMs >= 29 * 60_000 && (
          <div role="alert">
            录音即将达到30分钟上限，请在电脑端结束或继续手工记录。
          </div>
        )}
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

        {/* 操作按钮区 */}
        {!microphoneEnabled || pageState === "failed" || !heartbeatHealthy ? (
          <button
            aria-label="启用麦克风并待命"
            disabled={[
              "recording",
              "paused",
              "uploading",
              "processing",
            ].includes(pageState)}
            className="h5-btn-action h5-btn-action--primary"
            onClick={() => void enable()}
            type="button"
          >
            {heartbeatHealthy ? "🎙️ 启用麦克风并待命" : "重新连接并启用麦克风"}
          </button>
        ) : (
          <div style={{ display: "flex", gap: 10, width: "100%" }}>
            {isRecording && (
              <button
                className="h5-btn-action h5-btn-action--secondary"
                onClick={() => {
                  void interruptFromError(
                    new Error("医生在手机端点击了紧急静音暂停。"),
                  );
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
            💡 {wakeLockActive ? "屏幕常亮已请求" : "请保持屏幕常亮"}
          </span>
          <span className="h5-pill-stat">🔒 加密已上传: {chunkCount} 分片</span>
          <span className="h5-pill-stat h5-pill-stat--green">
            ⚡ {heartbeatHealthy ? "设备连接已确认" : "设备连接未确认"}
          </span>
        </div>
        <p className="h5-safety-notice">
          音频仅在工作层短期分片缓存 · 按批准的保留策略到期删除 ·
          绝不自动生成处方或正式医疗签署
        </p>
      </footer>
    </main>
  );
}
