import { Button, StatusBadge } from "@ai-clinic/ui";
import { useEffect, useRef, useState } from "react";
import {
  ScribeIdleMark,
  ScribeProcessingMark,
  ScribeSentMark,
  ScribeWaveformMark,
} from "./assets/figma/scribe-capture-marks";
import {
  deleteClinicalScribeAudio,
  generateClinicalScribeNoteDraft,
  getClinicalScribeCapability,
  getClinicalScribeNoteDraft,
  getClinicalScribeSession,
  getClinicalScribeTranscript,
  labelClinicalScribeSpeaker,
  startClinicalScribeSession,
  transcribeClinicalScribeSession,
  transitionClinicalScribeSession,
  uploadClinicalScribeAudio,
  type ClinicalScribeAction,
  type ClinicalScribeCapability,
  type ClinicalScribeNoteDraft,
  type ClinicalScribeSession,
  type ClinicalScribeSpeaker,
  type ClinicalScribeTranscript,
} from "./api/clinic-api";
import { convertBrowserAudioToWav } from "./clinical-scribe/browser-pcm-wav";
import { scribeArtifactIdempotencyKey } from "./clinical-scribe/artifact-idempotency";
import {
  scribeFieldLabel,
  scribeWorkingFactsFromDraft,
  type ScribeWorkingNoteFacts,
} from "./clinical-scribe/working-note-facts";

function requestKey(prefix: string): string {
  return `${prefix}:${globalThis.crypto.randomUUID()}`;
}

function statusLabel(session: ClinicalScribeSession): string {
  if (session.storageState === "DELETION_PENDING") {
    return "需处置：同意已撤回或删除请求待人工核对";
  }
  if (session.storageState === "DELETED") {
    return session.status === "CONSENT_WITHDRAWN"
      ? "同意已撤回，录音已删除"
      : "录音已停止，音频已彻底销毁";
  }
  return {
    RECORDING: "录音中",
    PAUSED: "已暂停",
    STOPPED: "已停止",
    CONSENT_WITHDRAWN: "同意已撤回，录音已删除",
  }[session.status];
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : "录音控制请求未完成。";
}

function withManualFallback(message: string): string {
  return /手工/u.test(message) ? message : `${message} 请继续手工病历。`;
}

function formatElapsed(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function recorderIsActive(recorder?: MediaRecorder): boolean {
  return recorder !== undefined && recorder.state !== "inactive";
}

async function readStoppedArtifacts(
  encounterId: string,
  sessionId: string,
): Promise<{
  transcript: ClinicalScribeTranscript | null;
  draft: ClinicalScribeNoteDraft | null;
}> {
  let transcript: ClinicalScribeTranscript | null = null;
  let draft: ClinicalScribeNoteDraft | null = null;
  try {
    transcript = await getClinicalScribeTranscript(encounterId, sessionId);
  } catch {
    transcript = null;
  }
  try {
    draft = await getClinicalScribeNoteDraft(encounterId, sessionId);
  } catch {
    draft = null;
  }
  return { transcript, draft };
}

async function fetchRemoteScribeState(encounterId: string): Promise<{
  capability: ClinicalScribeCapability;
  session: ClinicalScribeSession | null;
  transcript: ClinicalScribeTranscript | null;
  draft: ClinicalScribeNoteDraft | null;
}> {
  const capability = await getClinicalScribeCapability(encounterId);
  const session =
    capability.state === "READY"
      ? await getClinicalScribeSession(encounterId)
      : null;
  if (session?.status !== "STOPPED") {
    return { capability, session, transcript: null, draft: null };
  }
  const artifacts = await readStoppedArtifacts(encounterId, session.id);
  return {
    capability,
    session,
    transcript: artifacts.transcript,
    draft: artifacts.draft,
  };
}

function canStartAnotherSession(session: ClinicalScribeSession): boolean {
  return session.status !== "RECORDING" && session.status !== "PAUSED";
}

export function ClinicalScribePanel({
  encounterId,
  hidden,
  onConfirmAdopt,
  onLeave,
  patientCapture,
  patientCheckLabel,
}: {
  encounterId: string;
  hidden?: boolean;
  onConfirmAdopt?: (facts: ScribeWorkingNoteFacts) => void;
  onLeave?: () => void;
  patientCapture?: {
    displayName: string;
    demographics: string;
    patientNumber?: string;
  };
  patientCheckLabel?: string;
}) {
  const [capability, setCapability] = useState<ClinicalScribeCapability>();
  const [session, setSession] = useState<ClinicalScribeSession | null>(null);
  const [transcript, setTranscript] = useState<ClinicalScribeTranscript | null>(
    null,
  );
  const [noteDraft, setNoteDraft] = useState<ClinicalScribeNoteDraft | null>(
    null,
  );
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<string>();
  const [confirmed, setConfirmed] = useState(false);
  const [subject, setSubject] = useState<"PATIENT" | "LEGAL_REPRESENTATIVE">(
    "PATIENT",
  );
  const [method, setMethod] = useState<"VERBAL" | "WRITTEN">("VERBAL");
  const [busy, setBusy] = useState(false);
  const startRequestKey = useRef(requestKey("clinical-scribe-start"));
  const actionRequestKeys = useRef(new Map<string, string>());
  const audioUploadRequestKeys = useRef(new Map<string, string>());
  const recorderRef = useRef<MediaRecorder | undefined>(undefined);
  const streamRef = useRef<MediaStream | undefined>(undefined);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordingStartedAtRef = useRef<number | undefined>(undefined);
  const recordedDurationMsRef = useRef(1_000);
  const confirmAdoptHandler = useRef(onConfirmAdopt);
  confirmAdoptHandler.current = onConfirmAdopt;
  const [adopted, setAdopted] = useState(false);
  const [processing, setProcessing] = useState(false);

  function publishWorkingFacts(draft: ClinicalScribeNoteDraft | null): void {
    if (!draft) return;
    setNoteDraft(draft);
  }
  const [audioUploaded, setAudioUploaded] = useState(false);
  const [startingAnother, setStartingAnother] = useState(false);
  const [patientChecked, setPatientChecked] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const elapsedFrozenRef = useRef(0);
  const processingRef = useRef(false);
  const noteDraftRef = useRef<ClinicalScribeNoteDraft | null>(null);
  processingRef.current = processing;
  noteDraftRef.current = noteDraft;

  useEffect(() => {
    let active = true;
    setCapability(undefined);
    setSession(null);
    setTranscript(null);
    setNoteDraft(null);
    setState("loading");
    setError(undefined);
    setConfirmed(false);
    setPatientChecked(false);
    startRequestKey.current = requestKey("clinical-scribe-start");
    actionRequestKeys.current.clear();
    audioUploadRequestKeys.current.clear();
    setAudioUploaded(false);
    setStartingAnother(false);
    setAdopted(false);
    setProcessing(false);
    setElapsedMs(0);
    elapsedFrozenRef.current = 0;

    void fetchRemoteScribeState(encounterId)
      .then((remote) => {
        if (!active) return;
        setCapability(remote.capability);
        setSession(remote.session);
        setTranscript(remote.transcript);
        setNoteDraft(remote.draft);
        setAdopted(false);
        setState("ready");
      })
      .catch((requestError) => {
        if (!active) return;
        setError(errorText(requestError));
        setState("error");
      });

    return () => {
      active = false;
      recorderRef.current?.stop();
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, [encounterId]);

  useEffect(() => {
    function refreshIfIdle() {
      if (document.visibilityState === "hidden") return;
      if (recorderIsActive(recorderRef.current) || processingRef.current) {
        return;
      }
      void fetchRemoteScribeState(encounterId)
        .then((remote) => {
          setCapability(remote.capability);
          setSession(remote.session);
          setTranscript(remote.transcript);
          if (remote.draft && remote.draft.id !== noteDraftRef.current?.id) {
            setAdopted(false);
          }
          setNoteDraft(remote.draft);
          setState("ready");
        })
        .catch(() => undefined);
    }
    document.addEventListener("visibilitychange", refreshIfIdle);
    window.addEventListener("focus", refreshIfIdle);
    return () => {
      document.removeEventListener("visibilitychange", refreshIfIdle);
      window.removeEventListener("focus", refreshIfIdle);
    };
  }, [encounterId]);

  useEffect(() => {
    if (session?.status !== "RECORDING") return;
    const origin = recordingStartedAtRef.current ?? Date.now();
    if (!recordingStartedAtRef.current) {
      recordingStartedAtRef.current = origin;
    }
    const tick = () =>
      setElapsedMs(Date.now() - origin + elapsedFrozenRef.current);
    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [session?.status, session?.id]);

  async function start(): Promise<void> {
    if (!capability || capability.state !== "READY" || !confirmed) return;
    if (patientCheckLabel && !patientChecked) return;
    setBusy(true);
    setError(undefined);
    let stream: MediaStream | undefined;
    try {
      if (navigator.mediaDevices?.getUserMedia && "MediaRecorder" in window) {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }
      const next = await startClinicalScribeSession({
        encounterId,
        idempotencyKey: startRequestKey.current,
        consent: {
          materialVersion: capability.material.version,
          materialContentSha256: capability.material.contentSha256,
          subject,
          method,
          confirmedAt: new Date().toISOString(),
          explicitlyConfirmed: true,
        },
      });
      if (stream) {
        const recorder = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
          ? new MediaRecorder(stream, { mimeType: "audio/webm;codecs=opus" })
          : new MediaRecorder(stream);
        audioChunksRef.current = [];
        recorder.addEventListener("dataavailable", (event) => {
          if (event.data.size > 0) audioChunksRef.current.push(event.data);
        });
        recorder.start(1_000);
        recorderRef.current = recorder;
        streamRef.current = stream;
        recordingStartedAtRef.current = Date.now();
        elapsedFrozenRef.current = 0;
        setElapsedMs(0);
      }
      setSession(next);
      setAudioUploaded(false);
      setConfirmed(false);
      setPatientChecked(false);
      setStartingAnother(false);
      startRequestKey.current = requestKey("clinical-scribe-start");
    } catch (requestError) {
      stream?.getTracks().forEach((track) => track.stop());
      setError(errorText(requestError));
    } finally {
      setBusy(false);
    }
  }

  function artifactIdempotencyKey(
    sessionId: string,
    kind: "transcribe" | "note-draft",
  ): string {
    return scribeArtifactIdempotencyKey(sessionId, kind);
  }

  async function transition(
    action: ClinicalScribeAction,
    options?: { keepBusy?: boolean },
  ): Promise<ClinicalScribeSession | undefined> {
    if (!session) return;
    const logicalAction = `${session.id}:${session.version}:${action}`;
    let idempotencyKey = actionRequestKeys.current.get(logicalAction);
    if (!idempotencyKey) {
      idempotencyKey = requestKey(`clinical-scribe-${action.toLowerCase()}`);
      actionRequestKeys.current.set(logicalAction, idempotencyKey);
    }
    setBusy(true);
    setError(undefined);
    try {
      const next = await transitionClinicalScribeSession({
        encounterId,
        sessionId: session.id,
        action,
        expectedVersion: session.version,
        idempotencyKey,
      });
      actionRequestKeys.current.delete(logicalAction);
      setSession(next);
      if (action === "PAUSE") {
        recorderRef.current?.pause();
        const origin = recordingStartedAtRef.current ?? Date.now();
        elapsedFrozenRef.current =
          Date.now() - origin + elapsedFrozenRef.current;
        recordingStartedAtRef.current = undefined;
        setElapsedMs(elapsedFrozenRef.current);
      }
      if (action === "RESUME") {
        recorderRef.current?.resume();
        recordingStartedAtRef.current = Date.now();
      }
      if (action === "STOP" && recorderRef.current) {
        const recording = await stopBrowserRecording();
        const uploadKey =
          audioUploadRequestKeys.current.get(next.id) ??
          requestKey("clinical-scribe-audio-upload");
        audioUploadRequestKeys.current.set(next.id, uploadKey);
        await uploadClinicalScribeAudio({
          encounterId,
          sessionId: next.id,
          blob: recording.blob,
          fileName: `${next.id}.wav`,
          idempotencyKey: uploadKey,
        });
        audioUploadRequestKeys.current.delete(next.id);
        recordedDurationMsRef.current = recording.durationMs;
        setAudioUploaded(true);
      }
      if (action === "WITHDRAW_CONSENT") {
        discardBrowserRecording();
      }
      if (next.status === "STOPPED") {
        try {
          setTranscript(
            await getClinicalScribeTranscript(encounterId, next.id),
          );
        } catch {
          setTranscript(null);
        }
      }
      return next;
    } catch (requestError) {
      setError(errorText(requestError));
      return undefined;
    } finally {
      if (!options?.keepBusy) setBusy(false);
    }
  }

  async function recoverTranscriptAndDraft(): Promise<void> {
    if (!session || session.status !== "STOPPED") return;
    setBusy(true);
    setProcessing(true);
    setError(undefined);
    try {
      const nextTranscript = await transcribeClinicalScribeSession({
        encounterId,
        sessionId: session.id,
        idempotencyKey: artifactIdempotencyKey(session.id, "transcribe"),
        durationMs: recordedDurationMsRef.current,
        contentType: "audio/wav",
      });
      setTranscript(nextTranscript);
      setSession((current) =>
        current ? { ...current, storageState: "DELETED" } : current,
      );
      const nextDraft = await generateClinicalScribeNoteDraft({
        encounterId,
        sessionId: session.id,
        idempotencyKey: artifactIdempotencyKey(session.id, "note-draft"),
      });
      publishWorkingFacts(nextDraft);
    } catch (requestError) {
      setError(withManualFallback(errorText(requestError)));
    } finally {
      setBusy(false);
      setProcessing(false);
    }
  }

  async function stopBrowserRecording(): Promise<{
    blob: Blob;
    durationMs: number;
  }> {
    const recorder = recorderRef.current;
    if (!recorder) {
      throw new Error("浏览器未采集到录音，无法上传转写。");
    }
    const stopped = new Promise<void>((resolve) => {
      recorder.addEventListener("stop", () => resolve(), { once: true });
    });
    recorder.stop();
    await stopped;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    const source = new Blob(audioChunksRef.current, {
      type: recorder.mimeType.split(";")[0] || "audio/webm",
    });
    recorderRef.current = undefined;
    streamRef.current = undefined;
    const wav = await convertBrowserAudioToWav(source);
    return {
      blob: wav.blob,
      durationMs: Math.max(
        wav.durationMs,
        Date.now() - (recordingStartedAtRef.current ?? Date.now()),
      ),
    };
  }

  function discardBrowserRecording(): void {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    recorderRef.current = undefined;
    streamRef.current = undefined;
    audioChunksRef.current = [];
    setAudioUploaded(false);
  }

  async function labelSpeaker(
    spanId: string,
    speaker: ClinicalScribeSpeaker,
  ): Promise<void> {
    if (!session || !transcript) return;
    setBusy(true);
    setError(undefined);
    try {
      const next = await labelClinicalScribeSpeaker({
        encounterId,
        sessionId: session.id,
        spanId,
        speaker,
        expectedVersion: transcript.version,
      });
      setTranscript(next);
    } catch (requestError) {
      setError(errorText(requestError));
    } finally {
      setBusy(false);
    }
  }

  async function generateDraft(): Promise<ClinicalScribeNoteDraft | null> {
    if (!session) return null;
    setBusy(true);
    setError(undefined);
    try {
      const next = await generateClinicalScribeNoteDraft({
        encounterId,
        sessionId: session.id,
        idempotencyKey: artifactIdempotencyKey(session.id, "note-draft"),
      });
      publishWorkingFacts(next);
      return next;
    } catch (requestError) {
      setError(withManualFallback(errorText(requestError)));
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function stopAndGenerateDraft(): Promise<void> {
    if (!session) return;
    setBusy(true);
    setProcessing(true);
    setError(undefined);
    try {
      const stopped = await transition("STOP", { keepBusy: true });
      if (!stopped || stopped.status !== "STOPPED") return;
      const nextTranscript = await transcribeClinicalScribeSession({
        encounterId,
        sessionId: stopped.id,
        idempotencyKey: artifactIdempotencyKey(stopped.id, "transcribe"),
        durationMs: recordedDurationMsRef.current,
        contentType: "audio/wav",
      });
      setTranscript(nextTranscript);
      setSession((current) =>
        current ? { ...current, storageState: "DELETED" } : current,
      );
      const nextDraft = await generateClinicalScribeNoteDraft({
        encounterId,
        sessionId: stopped.id,
        idempotencyKey: artifactIdempotencyKey(stopped.id, "note-draft"),
      });
      publishWorkingFacts(nextDraft);
    } catch (requestError) {
      setError(withManualFallback(errorText(requestError)));
    } finally {
      setBusy(false);
      setProcessing(false);
    }
  }

  function confirmAdopt(): void {
    if (!noteDraft) return;
    setAdopted(true);
    confirmAdoptHandler.current?.(scribeWorkingFactsFromDraft(noteDraft));
  }

  async function deleteAudio(): Promise<void> {
    if (!session) return;
    setBusy(true);
    setError(undefined);
    try {
      const next = await deleteClinicalScribeAudio({
        encounterId,
        sessionId: session.id,
      });
      setSession(next);
    } catch (requestError) {
      setError(errorText(requestError));
    } finally {
      setBusy(false);
    }
  }

  const recording =
    session?.status === "RECORDING" || session?.status === "PAUSED";
  const startReady = confirmed && (!patientCheckLabel || patientChecked);
  const canStart =
    state === "ready" &&
    capability?.state === "READY" &&
    (!session || startingAnother);
  const captureSent = Boolean(
    session &&
    session.status === "STOPPED" &&
    noteDraft &&
    !processing &&
    !startingAnother,
  );
  const captureStage = recording
    ? "recording"
    : processing
      ? "processing"
      : captureSent
        ? "sent"
        : "idle";
  const badgeLabel = adopted
    ? "已采用 · 尚未正式确认"
    : noteDraft
      ? "AI 草稿 · 待医生确认"
      : processing
        ? "正在生成草稿"
        : recording
          ? "正在录音"
          : state === "error" || capability?.state !== "READY"
            ? "请继续手工记录"
            : "录音将生成待确认草稿";
  const badgeTone: "warning" | "neutral" =
    adopted || noteDraft || recording || processing ? "warning" : "neutral";
  const captureStatus =
    captureStage === "recording"
      ? session?.status === "PAUSED"
        ? "已暂停"
        : "录音中"
      : captureStage === "processing"
        ? "处理中"
        : captureStage === "sent"
          ? "已发送"
          : "员工端";
  const captureStatusTone: "danger" | "info" | "success" | "neutral" =
    captureStage === "recording"
      ? "danger"
      : captureStage === "processing"
        ? "info"
        : captureStage === "sent"
          ? "success"
          : "neutral";

  return (
    <section
      aria-labelledby="ai-assistant-title"
      className={[
        "ai-assistant",
        "scribe-card",
        hidden ? "scribe-card--desktop-hidden" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      data-capture-stage={captureStage}
      hidden={hidden}
    >
      <header className="ai-assistant__header scribe-card__header">
        <div className="scribe-card__title-pc">
          <p className="eyebrow">AI 辅助病历</p>
          <h2 id="ai-assistant-title">AI 辅助病历</h2>
        </div>
        <div className="scribe-capture-chrome">
          <p className="scribe-capture-chrome__title">录音采集</p>
          <StatusBadge tone={captureStatusTone}>{captureStatus}</StatusBadge>
        </div>
        <div className="ai-assistant__actions">
          <StatusBadge tone={badgeTone}>{badgeLabel}</StatusBadge>
        </div>
      </header>
      {patientCapture ? (
        <div className="scribe-capture-patient">
          <p className="scribe-capture-patient__name">
            {patientCapture.displayName}
            {"　"}
            {patientCapture.demographics}
          </p>
          <p className="scribe-capture-patient__meta">
            {patientCapture.patientNumber
              ? `患者号 ${patientCapture.patientNumber}`
              : "患者号未记录"}
            {" · 接诊进行中"}
          </p>
          {patientChecked ? (
            <p className="scribe-capture-patient__checked">✓ 已核对当前患者</p>
          ) : (
            <p className="scribe-capture-patient__pending">请先核对当前患者</p>
          )}
        </div>
      ) : null}
      <div className="scribe-capture-stage">
        {captureStage === "idle" ? (
          <>
            <ScribeIdleMark />
            <p className="scribe-capture-stage__title">准备开始录音</p>
            <p className="scribe-capture-stage__hint">
              确认已完成告知/同意后主动开始
            </p>
          </>
        ) : null}
        {captureStage === "recording" ? (
          <>
            <span
              className="scribe-timer scribe-timer--capture"
              aria-hidden="true"
            >
              {formatElapsed(elapsedMs)}
            </span>
            <p className="scribe-capture-stage__hint">录音状态持续可见</p>
            <ScribeWaveformMark />
          </>
        ) : null}
        {captureStage === "processing" ? (
          <>
            <ScribeProcessingMark />
            <p className="scribe-capture-stage__title">正在加密上传</p>
            <p className="scribe-capture-stage__hint">
              上传、转写并生成 AI 草稿，请保持页面打开
            </p>
            <div
              aria-label="正在处理上传与草稿生成"
              className="scribe-capture-progress"
              role="progressbar"
            >
              <span className="scribe-capture-progress__bar" />
            </div>
          </>
        ) : null}
        {captureStage === "sent" ? (
          <>
            <ScribeSentMark />
            <p className="scribe-capture-stage__title">已发送到电脑端</p>
            <p className="scribe-capture-stage__hint">
              请在 PC 紫色 AI 卡核对并确认采用
            </p>
          </>
        ) : null}
      </div>
      <p className="ai-assistant__guidance">
        录音将生成待确认草稿。确认采用只写入可编辑病历草稿，不等于确认正式病历。
      </p>
      <p className="scribe-capture-hint" role="status">
        {captureStage === "idle"
          ? "录音默认关闭 · 拒绝录音不影响正常问诊"
          : captureStage === "recording"
            ? "暂停、继续、结束均保持单手可操作"
            : captureStage === "processing"
              ? "处理中仍可继续手工问诊"
              : "手机端只负责采集。请在电脑上核对转写并确认采用。"}
      </p>
      <p className="ai-assistant__status" role="status">
        切回本页时会重新读取该次接诊的录音与草稿。若仍看不到另一台设备的结果，请刷新或重新进入该次接诊。
      </p>
      <strong className="scribe-card__state" role="status">
        {state === "loading" && "○ 正在核对授权与存储"}
        {state === "error" && "! 不可用"}
        {state === "ready" && !session && "○ 未开始"}
        {state === "ready" && session && `● ${statusLabel(session)}`}
      </strong>

      {state === "error" && (
        <p className="scribe-card__alert" role="status">
          {error} 网络或服务异常，已自动降级为手工模式，病历填写不受影响。
        </p>
      )}

      {state === "ready" && capability?.mode === "MANUAL_WORKFLOW_ONLY" && (
        <p className="scribe-card__alert" role="status">
          网络或录音服务暂时不可用，已自动降级为手工模式。医生可手工录入病历，流程不受阻。
        </p>
      )}

      {state === "ready" &&
        capability?.state === "UNAVAILABLE_CONSENT_MATERIAL" && (
          <p className="scribe-card__alert" role="alert">
            尚无经批准、可核验版本的知情同意文本。录音保持关闭。
          </p>
        )}

      {state === "ready" &&
        capability?.state === "UNAVAILABLE_PROVIDER_SECRET" && (
          <p className="scribe-card__alert" role="alert">
            转写密钥尚未在诊所管理后台配置。录音保持关闭，请继续手工病历。
          </p>
        )}

      {state === "ready" && capability?.state === "UNAVAILABLE_STORAGE" && (
        <p className="scribe-card__alert" role="alert">
          加密存储不可用。录音保持关闭，手工病历不受影响。
        </p>
      )}

      {canStart && capability?.material ? (
        <div className="scribe-consent">
          {capability.material.syntheticTestOnly && (
            <p className="scribe-card__test-flag">
              测试材料：不得用于真实患者或真实录音。
            </p>
          )}
          <p className="scribe-consent__text">
            {capability.material.displayText}
          </p>
          <div className="scribe-consent__fields">
            <label>
              同意主体
              <select
                value={subject}
                onChange={(event) =>
                  setSubject(
                    event.target.value as "PATIENT" | "LEGAL_REPRESENTATIVE",
                  )
                }
              >
                <option value="PATIENT">患者本人</option>
                <option value="LEGAL_REPRESENTATIVE">法定代理人</option>
              </select>
            </label>
            <label>
              确认方式
              <select
                value={method}
                onChange={(event) =>
                  setMethod(event.target.value as "VERBAL" | "WRITTEN")
                }
              >
                <option value="VERBAL">口头确认</option>
                <option value="WRITTEN">书面确认</option>
              </select>
            </label>
          </div>
          <label className="scribe-consent__confirmation">
            <input
              checked={confirmed}
              onChange={(event) => setConfirmed(event.target.checked)}
              type="checkbox"
            />
            我已向上述主体展示并说明此版本文本，且已获得明确同意。
          </label>
          {patientCheckLabel ? (
            <label className="scribe-consent__confirmation">
              <input
                checked={patientChecked}
                onChange={(event) => setPatientChecked(event.target.checked)}
                type="checkbox"
              />
              已核对当前患者（{patientCheckLabel}）
            </label>
          ) : null}
        </div>
      ) : null}

      {state === "ready" && session && !startingAnother ? (
        <div className="scribe-session">
          <dl>
            <div>
              <dt>同意版本</dt>
              <dd>{session.consent.materialVersion}</dd>
            </div>
            <div>
              <dt>音频保留</dt>
              <dd>
                {session.storageState === "DELETED"
                  ? "已彻底销毁"
                  : session.storageState === "DELETION_PENDING"
                    ? "待人工核对删除"
                    : `至 ${new Date(session.expiresAt).toLocaleString("zh-CN")}（默认24小时后物理删除）`}
              </dd>
            </div>
          </dl>
          {session.storageState === "DELETED" && (
            <p className="scribe-card__notice" role="status">
              录音容器已彻底销毁，不可恢复。
            </p>
          )}
          {error && (
            <p className="scribe-card__alert" role="alert">
              {error}
            </p>
          )}
          {session.status === "STOPPED" && !transcript && (
            <Button
              disabled={busy}
              onClick={() => void recoverTranscriptAndDraft()}
              type="button"
              variant="secondary"
            >
              生成转写并生成草稿
            </Button>
          )}
          {session.status === "STOPPED" &&
            !transcript &&
            !audioUploaded &&
            session.storageState !== "DELETED" && (
              <p className="scribe-card__alert" role="status">
                浏览器尚未上传可转写音频；请继续手工病历。
              </p>
            )}
          {transcript ? (
            <details className="scribe-transcript">
              <summary>查看转写并标注说话人</summary>
              <p>说话人需医生手工标注。不确定时保持未知，不猜测。</p>
              <ul>
                {transcript.spans.map((span) => (
                  <li key={span.id}>
                    <p>{span.revisedText}</p>
                    {span.uncertainty !== "NONE" && (
                      <p>低置信度或不确定，需人工核对。</p>
                    )}
                    <label>
                      说话人
                      <select
                        aria-label={`说话人 ${span.id}`}
                        disabled={busy}
                        onChange={(event) =>
                          void labelSpeaker(
                            span.id,
                            event.target.value as ClinicalScribeSpeaker,
                          )
                        }
                        value={span.speaker}
                      >
                        <option value="UNKNOWN">未知</option>
                        <option value="DOCTOR">医生</option>
                        <option value="PATIENT">患者</option>
                      </select>
                    </label>
                  </li>
                ))}
              </ul>
              {!noteDraft ? (
                <Button
                  disabled={busy}
                  onClick={() => void generateDraft()}
                  type="button"
                  variant="secondary"
                >
                  生成病历草稿
                </Button>
              ) : null}
            </details>
          ) : null}
          {noteDraft ? (
            <div className="scribe-note-draft">
              <p role="status">
                {adopted
                  ? "已写入病历草稿，尚未确认正式病历。"
                  : "AI 草稿待确认。确认采用后进入可编辑病历草稿，不是正式病历。"}
              </p>
              {noteDraft.fields.map((field) => (
                <p key={field.field}>
                  {scribeFieldLabel(field.field)}：{field.text}
                </p>
              ))}
            </div>
          ) : null}
          <details className="scribe-danger">
            <summary>更多操作</summary>
            {session.status === "STOPPED" &&
            session.storageState !== "DELETED" ? (
              <Button
                disabled={busy}
                onClick={() => void deleteAudio()}
                type="button"
                variant="secondary"
              >
                销毁音频
              </Button>
            ) : null}
            {session.status !== "CONSENT_WITHDRAWN" ? (
              <Button
                disabled={busy}
                onClick={() => void transition("WITHDRAW_CONSENT")}
                type="button"
                variant="secondary"
              >
                撤回同意并删除
              </Button>
            ) : null}
          </details>
        </div>
      ) : null}
      <div className="scribe-card__toolbar">
        <div className="scribe-record-controls">
          {recording ? (
            <span className="scribe-timer scribe-timer--toolbar" role="timer">
              {session?.status === "PAUSED" ? "已暂停" : "录音中"}{" "}
              {formatElapsed(elapsedMs)}
            </span>
          ) : null}
          {canStart ? (
            <Button
              aria-label={startReady ? "已完成告知，开始录音" : "开始录音"}
              className="scribe-record-action"
              disabled={!startReady || busy}
              onClick={() => void start()}
              type="button"
              variant="primary"
            >
              开始录音
            </Button>
          ) : null}
          {session?.status === "RECORDING" ? (
            <Button
              disabled={busy}
              onClick={() => void transition("PAUSE")}
              type="button"
              variant="secondary"
            >
              暂停
            </Button>
          ) : null}
          {session?.status === "PAUSED" ? (
            <Button
              disabled={busy}
              onClick={() => void transition("RESUME")}
              type="button"
              variant="secondary"
            >
              继续
            </Button>
          ) : null}
          {recording ? (
            <Button
              aria-label={processing ? "正在生成草稿…" : "结束录音并生成草稿"}
              className="scribe-record-action scribe-record-action--stop"
              disabled={busy}
              onClick={() => void stopAndGenerateDraft()}
              type="button"
              variant="primary"
            >
              <span className="scribe-copy-desktop">
                {processing ? "正在生成草稿…" : "结束录音并生成草稿"}
              </span>
              <span className="scribe-copy-mobile">结束并上传</span>
            </Button>
          ) : null}
          {noteDraft && !adopted ? (
            <Button
              className="ai-assistant__adopt"
              disabled={busy}
              onClick={confirmAdopt}
              type="button"
              variant="primary"
            >
              确认采用到病历草稿
            </Button>
          ) : null}
          {captureSent && onLeave ? (
            <Button
              className="scribe-capture-complete"
              onClick={onLeave}
              type="button"
              variant="primary"
            >
              完成
            </Button>
          ) : null}
          {session &&
          canStartAnotherSession(session) &&
          capability?.state === "READY" &&
          !startingAnother ? (
            <Button
              disabled={busy}
              onClick={() => {
                setStartingAnother(true);
                setConfirmed(false);
                setAdopted(false);
                setError(undefined);
              }}
              type="button"
              variant="secondary"
            >
              再录一段
            </Button>
          ) : null}
          {onLeave && captureStage === "idle" ? (
            <Button
              className="scribe-capture-leave"
              onClick={onLeave}
              type="button"
              variant="secondary"
            >
              返回电脑端
            </Button>
          ) : null}
        </div>
      </div>
    </section>
  );
}
