import { useEffect, useMemo, useRef, useState } from "react";
import {
  getClinicalScribeCapability,
  getClinicalScribeCaptureRun,
  getClinicalScribeNoteDraft,
  getClinicalScribeSessionState,
  getClinicalScribeSessionHistory,
  getCurrentClinicalScribeCaptureDevice,
  finalizeClinicalScribeCapture,
  maskPatientLabel,
  setActiveClinicalScribeEncounter,
  startClinicalScribeSession,
  transitionClinicalScribeSession,
  type CaptureDeviceView,
  type CaptureRunView,
  type ClinicalScribeAction,
  type ClinicalScribeCapability,
  type ClinicalScribeNoteDraft,
  type ClinicalScribeSession,
} from "./api/clinic-api";
import {
  scribeFieldLabel,
  scribeWorkingFactsFromDraft,
  type ScribeWorkingNoteFacts,
  type ScribeWorkingNoteAdoptionResult,
  type ScribeWorkingNoteAdoptionOptions,
} from "./clinical-scribe/working-note-facts";
import { generateQrSvg } from "./clinical-scribe/qr-code-svg";
import { RemoteClinicalScribeTranscriptPreview } from "./RemoteClinicalScribeCard.transcript-preview";

function requestKey(prefix: string): string {
  return `${prefix}:${crypto.randomUUID()}`;
}

function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1_000));
  return `${String(Math.floor(totalSeconds / 60)).padStart(2, "0")}:${String(totalSeconds % 60).padStart(2, "0")}`;
}

function deviceIsLive(device: CaptureDeviceView | null): boolean {
  if (!device || !["READY", "BUSY"].includes(device.state)) return false;
  const age = Date.now() - Date.parse(device.lastHeartbeatAt);
  return Number.isFinite(age) && age >= 0 && age < 10_000;
}

function captureLabel(
  capture: CaptureRunView | null,
  device: CaptureDeviceView | null,
): string {
  if (!deviceIsLive(device)) return "手机离线";
  if (!device) return "手机离线";
  if (Date.now() - Date.parse(device.lastHeartbeatAt) >= 5_000) {
    return "手机连接不稳定";
  }
  if (
    device.microphoneReady !== true &&
    (!capture ||
      ["DRAFT_READY", "FAILED", "CONSENT_WITHDRAWN"].includes(capture.state))
  )
    return "手机在线 · 请启用麦克风";
  if (!capture)
    return device.microphoneReady !== true
      ? "手机在线 · 请启用麦克风"
      : device.state === "READY"
        ? "手机待命"
        : "等待会话";
  return {
    STARTING: "等待手机确认",
    RECORDING: `录音中 ${formatDuration(capture.activeRecordingMs)}`,
    PAUSED: `已暂停 ${formatDuration(capture.activeRecordingMs)}`,
    UPLOADING: "上传尾片",
    TRANSCRIBING: "正在转写",
    DRAFTING: capture.failureCode?.startsWith("CAPTURE_DRAFT_")
      ? "提炼未完成 · 可核对转写或重试"
      : "正在结构化提炼",
    DRAFT_READY: "提炼草稿就绪",
    INTERRUPTED: "采音已中断",
    FAILED: capture.failureCode?.startsWith("CAPTURE_DRAFT_")
      ? "提炼未完成 · 可核对转写或重试"
      : "处理失败",
    CONSENT_WITHDRAWN: "同意已撤回",
  }[capture.state];
}

function errorText(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "录音控制请求未完成；请继续手工病历。";
}

export function RemoteClinicalScribeCard({
  encounterId,
  patientCheckLabel,
  onConfirmAdopt,
  adoptionBlockReason,
  encounterStartedAt,
  onOpenNewEncounter,
}: {
  encounterId: string;
  patientCheckLabel: string;
  adoptionBlockReason?: string;
  encounterStartedAt?: string;
  onOpenNewEncounter?: () => void;
  onConfirmAdopt: (
    facts: ScribeWorkingNoteFacts,
    options?: ScribeWorkingNoteAdoptionOptions,
  ) => ScribeWorkingNoteAdoptionResult;
}) {
  const [capability, setCapability] = useState<ClinicalScribeCapability>();
  const [device, setDevice] = useState<CaptureDeviceView | null>(null);
  const [session, setSession] = useState<ClinicalScribeSession | null>(null);
  const [capture, setCapture] = useState<CaptureRunView | null>(null);
  const [draft, setDraft] = useState<ClinicalScribeNoteDraft | null>(null);
  const [patientChecked, setPatientChecked] = useState(false);
  const [consentConfirmed, setConsentConfirmed] = useState(false);
  const [subject, setSubject] = useState<"PATIENT" | "LEGAL_REPRESENTATIVE">(
    "PATIENT",
  );
  const [method, setMethod] = useState<"VERBAL" | "WRITTEN">("VERBAL");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [adoptedDraftKey, setAdoptedDraftKey] = useState<string>();
  const [continuation, setContinuation] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const sessionStartedHereRef = useRef<string | undefined>(undefined);
  const [segments, setSegments] = useState<ClinicalScribeSession[]>([]);
  const [reviewSessionId, setReviewSessionId] = useState<string>();
  const [historyError, setHistoryError] = useState<string>();
  const actionFlightRef = useRef(false);
  const reviewEpochRef = useRef(0);
  const [recoveryChecked, setRecoveryChecked] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const bindingIntentRef = useRef<string>("");
  const recoverableErrorRef = useRef<string | undefined>(undefined);
  const actionKeys = useRef(new Map<string, string>());
  const requestEpoch = useRef(0);
  const currentCaptureSessionRef = useRef(capture?.sessionId);
  currentCaptureSessionRef.current = capture?.sessionId;
  const selectedSession = reviewSessionId
    ? session?.id === reviewSessionId
      ? session
      : segments.find((segment) => segment.id === reviewSessionId)
    : session;
  const currentDraft =
    draft &&
    draft.encounterId === encounterId &&
    draft.sessionId === selectedSession?.id &&
    selectedSession.status !== "CONSENT_WITHDRAWN" &&
    (reviewSessionId ||
      (capture?.state === "DRAFT_READY" &&
        capture.encounterId === encounterId &&
        capture.sessionId === session?.id))
      ? draft
      : undefined;
  const workingFacts = currentDraft
    ? scribeWorkingFactsFromDraft(currentDraft)
    : undefined;
  const draftKey = currentDraft
    ? JSON.stringify([
        encounterId,
        currentDraft.sessionId,
        currentDraft.id,
        currentDraft.version,
      ])
    : undefined;
  const hasWorkingFacts = Boolean(
    workingFacts?.subjective || workingFacts?.objective,
  );
  const adopted =
    hasWorkingFacts && draftKey !== undefined && adoptedDraftKey === draftKey;

  const captureUrl = useMemo(() => {
    if (typeof window !== "undefined") {
      return `${window.location.origin}/scribe-capture`;
    }
    return "https://clinic-preview.boonai.cn/scribe-capture";
  }, []);

  const qrSvg = useMemo(() => {
    return generateQrSvg(captureUrl, 160);
  }, [captureUrl]);

  function recordError(requestError: unknown) {
    const text = errorText(requestError);
    const code =
      requestError instanceof Error && "code" in requestError
        ? requestError.code
        : text;
    recoverableErrorRef.current = [
      "CAPTURE_COMMAND_TIMEOUT",
      "CAPTURE_DEVICE_OFFLINE",
    ].includes(String(code))
      ? text
      : undefined;
    setError(text);
  }

  useEffect(() => {
    requestEpoch.current += 1;
    let cancelled = false;
    bindingIntentRef.current = "";
    setCapability(undefined);
    setDevice(null);
    setSession(null);
    setCapture(null);
    setDraft(null);
    setPatientChecked(false);
    setConsentConfirmed(false);
    setBusy(false);
    setAdoptedDraftKey(undefined);
    setContinuation(false);
    setPreviewOpen(false);
    sessionStartedHereRef.current = undefined;
    setSegments([]);
    setReviewSessionId(undefined);
    setHistoryError(undefined);
    reviewEpochRef.current += 1;
    actionFlightRef.current = false;
    setRecoveryChecked(false);
    setError(undefined);
    void Promise.all([
      getClinicalScribeCapability(encounterId),
      getCurrentClinicalScribeCaptureDevice(),
      getClinicalScribeSessionState(encounterId),
    ])
      .then(([nextCapability, nextDevice, state]) => {
        if (cancelled) return;
        setCapability(nextCapability);
        setDevice(nextDevice);
        setSession(state.session);
        setCapture(state.capture);
      })
      .catch((requestError) => {
        if (!cancelled) recordError(requestError);
      });
    return () => {
      cancelled = true;
      requestEpoch.current += 1;
    };
  }, [encounterId]);

  useEffect(() => {
    if (capability?.state !== "READY" && !session) return;
    let cancelled = false;
    let retryTimer: number | undefined;
    const load = async () => {
      try {
        const history = await getClinicalScribeSessionHistory(encounterId);
        if (cancelled) return;
        setSegments(history);
        setHistoryError(undefined);
        setContinuation((previous) => previous || history.length > 1);
      } catch {
        if (cancelled) return;
        setHistoryError(
          "分段记录暂未加载，正在重新读取；上一段已保留，手工病历可继续。",
        );
        retryTimer = window.setTimeout(() => void load(), 1_000);
      }
    };
    void load();
    return () => {
      cancelled = true;
      window.clearTimeout(retryTimer);
    };
  }, [encounterId, session?.id, session?.status, capability?.state]);

  async function reviewSegment(segment: ClinicalScribeSession) {
    if (
      segment.encounterId !== encounterId ||
      segment.status === "CONSENT_WITHDRAWN"
    )
      return;
    const epoch = requestEpoch.current;
    const reviewEpoch = ++reviewEpochRef.current;
    setReviewSessionId(segment.id);
    setDraft(null);
    try {
      const nextDraft = await getClinicalScribeNoteDraft(
        encounterId,
        segment.id,
      );
      if (
        requestEpoch.current !== epoch ||
        reviewEpochRef.current !== reviewEpoch
      )
        return;
      setDraft(nextDraft);
      setPreviewOpen(true);
      setError(undefined);
    } catch (requestError) {
      if (
        requestEpoch.current === epoch &&
        reviewEpochRef.current === reviewEpoch
      )
        recordError(requestError);
    }
  }

  useEffect(() => {
    setRecoveryChecked(false);
  }, [encounterId, session?.id, capture?.commandVersion]);

  useEffect(() => {
    let cancelled = false;
    let inFlight = false;
    let boundKey = "";
    let bindInFlight = false;
    const poll = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const [nextDevice, nextState, polledCapture] = await Promise.all([
          getCurrentClinicalScribeCaptureDevice(),
          getClinicalScribeSessionState(encounterId),
          session
            ? getClinicalScribeCaptureRun(encounterId, session.id)
            : Promise.resolve(null),
        ]);
        if (cancelled) return;
        const closed =
          session &&
          ["RECORDING", "PAUSED"].includes(session.status) &&
          nextState.session?.id === session.id &&
          nextState.session.version >= session.version &&
          nextState.session &&
          ["STOPPED", "CONSENT_WITHDRAWN"].includes(nextState.session.status);
        const nextCapture =
          closed && deviceIsLive(nextDevice) && nextDevice?.state === "READY"
            ? nextState.capture
            : session
              ? polledCapture
              : nextState.capture;
        setDevice(nextDevice);
        // Preserve a just-created session while its state read is in flight.
        // Only a matching session's closure can retire the current control state.
        if (!session || closed) {
          if (JSON.stringify(nextState.session) !== JSON.stringify(session))
            setSession(nextState.session);
        }
        setCapture(nextCapture);
        if (
          nextCapture?.state === "DRAFT_READY" &&
          !draft &&
          !reviewSessionId
        ) {
          const nextDraft = await getClinicalScribeNoteDraft(
            encounterId,
            nextCapture.sessionId,
          );
          if (cancelled) return;
          setDraft(nextDraft);
          setPreviewOpen(
            nextDraft?.sessionId === sessionStartedHereRef.current,
          );
        }

        const live = nextDevice && deviceIsLive(nextDevice) ? nextDevice : null;
        if (cancelled) return;
        if (
          live &&
          bindingIntentRef.current &&
          live.activeEncounterId &&
          live.activeEncounterId !== encounterId
        ) {
          setError("手机已对接其他就诊，请核对后重新打开当前就诊。");
        }
        const maskedLabel = patientCheckLabel
          ? maskPatientLabel(patientCheckLabel)
          : "";
        const liveKey = live ? `${live.id}:${encounterId}:${maskedLabel}` : "";
        if (
          live &&
          live.activeEncounterId === encounterId &&
          live.activePatientLabel === maskedLabel
        ) {
          boundKey = liveKey;
        }
        if (
          live?.state === "READY" &&
          live.activeEncounterId === encounterId &&
          (!nextState.session ||
            ["STOPPED", "CONSENT_WITHDRAWN"].includes(
              nextState.session.status,
            )) &&
          (!nextCapture ||
            ["FAILED", "CONSENT_WITHDRAWN", "DRAFT_READY"].includes(
              nextCapture.state,
            ))
        ) {
          setError((previous) =>
            previous === recoverableErrorRef.current ? undefined : previous,
          );
        }
        if (
          live &&
          boundKey !== liveKey &&
          !bindInFlight &&
          bindingIntentRef.current !== liveKey
        ) {
          if (cancelled) return;
          bindInFlight = true;
          try {
            bindingIntentRef.current = liveKey;
            const bound = await setActiveClinicalScribeEncounter({
              deviceId: live.id,
              expectedBindingVersion: live.bindingVersion ?? 0,
              encounterId,
              patientLabel: maskedLabel,
            });
            if (cancelled) return;
            if (bound) {
              boundKey = `${bound.id}:${encounterId}:${maskedLabel}`;
              setDevice(bound);
            }
          } catch (requestError) {
            if (!cancelled) recordError(requestError);
          } finally {
            bindInFlight = false;
          }
        }
      } catch (requestError) {
        if (!cancelled) recordError(requestError);
      } finally {
        inFlight = false;
      }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 1_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [draft, encounterId, patientCheckLabel, session, reviewSessionId]);

  async function start() {
    if (!canStart || actionFlightRef.current) return;
    actionFlightRef.current = true;
    if (
      capability?.state !== "READY" ||
      !capability.material ||
      !device ||
      !deviceIsLive(device) ||
      device.state !== "READY" ||
      ((device.bindingVersion ?? 0) > 0 &&
        device.activeEncounterId !== encounterId)
    )
      return;
    const epoch = requestEpoch.current;
    setBusy(true);
    setError(undefined);
    try {
      const next = await startClinicalScribeSession({
        encounterId,
        idempotencyKey: requestKey("remote-scribe-start"),
        captureDeviceId: device.id,
        consent: {
          materialVersion: capability.material.version,
          materialContentSha256: capability.material.contentSha256,
          subject,
          method,
          confirmedAt: new Date().toISOString(),
          explicitlyConfirmed: true,
        },
      });
      if (requestEpoch.current !== epoch) return;
      sessionStartedHereRef.current = next.id;
      setPreviewOpen(false);
      setContinuation(continuation || capture?.state === "DRAFT_READY");
      setDraft(null);
      setReviewSessionId(undefined);
      reviewEpochRef.current += 1;
      setAdoptedDraftKey(undefined);
      setRecoveryChecked(false);
      setSession(next);
      const nextCapture = await getClinicalScribeCaptureRun(
        encounterId,
        next.id,
      );
      if (requestEpoch.current !== epoch) return;
      setCapture(nextCapture);
    } catch (requestError) {
      if (requestEpoch.current === epoch) recordError(requestError);
    } finally {
      if (requestEpoch.current === epoch) {
        actionFlightRef.current = false;
        setBusy(false);
      }
    }
  }

  async function act(action: ClinicalScribeAction, targetSession = session) {
    if (!targetSession || actionFlightRef.current) return;
    actionFlightRef.current = true;
    const epoch = requestEpoch.current;
    setBusy(true);
    setError(undefined);
    if (action === "WITHDRAW_CONSENT") {
      setConsentConfirmed(false);
      setDraft(null);
      setAdoptedDraftKey(undefined);
    }
    const identity = `${targetSession.id}:${targetSession.version}:${action}`;
    const key =
      actionKeys.current.get(identity) ??
      requestKey(`remote-scribe-${action.toLowerCase()}`);
    actionKeys.current.set(identity, key);
    try {
      const next = await transitionClinicalScribeSession({
        encounterId,
        sessionId: targetSession.id,
        action,
        expectedVersion: targetSession.version,
        idempotencyKey: key,
      });
      if (requestEpoch.current !== epoch) return;
      setSession(next);
      const nextCapture = await getClinicalScribeCaptureRun(
        encounterId,
        next.id,
      );
      if (requestEpoch.current !== epoch) return;
      setCapture(nextCapture);
    } catch (requestError) {
      if (requestEpoch.current === epoch) recordError(requestError);
    } finally {
      if (requestEpoch.current === epoch) {
        actionFlightRef.current = false;
        setBusy(false);
      }
    }
  }

  function adopt(mode: "FILL_EMPTY" | "APPEND" = "FILL_EMPTY") {
    if (adoptionBlockReason) {
      setError(adoptionBlockReason);
      return;
    }
    if (!workingFacts || !hasWorkingFacts || busy) return;
    const result = draftKey
      ? onConfirmAdopt(workingFacts, { mode, sourceKey: draftKey })
      : onConfirmAdopt(workingFacts);
    if (!result || result.outcome === "BLOCKED") {
      setError(result?.message ?? "未能回填病历草稿，请核对当前接诊后重试。");
      return;
    }
    setError(undefined);
    setAdoptedDraftKey(draftKey);
    setPreviewOpen(false);
  }

  async function retryProcessing() {
    if (!capture || actionFlightRef.current) return;
    actionFlightRef.current = true;
    const epoch = requestEpoch.current;
    const retrySessionId = capture.sessionId;
    setBusy(true);
    setError(undefined);
    try {
      const next = await finalizeClinicalScribeCapture({
        encounterId,
        sessionId: capture.sessionId,
        deviceId: capture.deviceId,
      });
      if (
        requestEpoch.current === epoch &&
        currentCaptureSessionRef.current === retrySessionId
      )
        setCapture(next);
    } catch (requestError) {
      if (
        requestEpoch.current === epoch &&
        currentCaptureSessionRef.current === retrySessionId
      )
        recordError(requestError);
    } finally {
      if (requestEpoch.current === epoch) {
        actionFlightRef.current = false;
        setBusy(false);
      }
    }
  }

  function handleCopyLink() {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(captureUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    }
  }

  const canStart =
    capability?.state === "READY" &&
    device?.state === "READY" &&
    device.microphoneReady === true &&
    deviceIsLive(device) &&
    (!(device.bindingVersion ?? 0) ||
      device.activeEncounterId === encounterId) &&
    patientChecked &&
    consentConfirmed &&
    !busy &&
    !historyError &&
    (!session || ["STOPPED", "CONSENT_WITHDRAWN"].includes(session.status));
  const state = capture?.state;
  const isRecording = state === "RECORDING";
  const isHistoricalEncounter =
    encounterStartedAt !== undefined &&
    new Date(encounterStartedAt).toLocaleDateString("en-CA", {
      timeZone: "Asia/Shanghai",
    }) !==
      new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Shanghai" });
  const canPause = isRecording;
  const canResume =
    (session?.status === "PAUSED" ||
      (session?.status === "RECORDING" && state === "INTERRUPTED")) &&
    device?.microphoneReady === true &&
    deviceIsLive(device) &&
    (!(device.bindingVersion ?? 0) ||
      device.activeEncounterId === encounterId) &&
    capture?.failureCode !== "CAPTURE_ENCOUNTER_CHANGED" &&
    capture?.failureCode !== "CAPTURE_COMMAND_TIMEOUT" &&
    capture?.commandVersion === capture?.acknowledgedCommandVersion &&
    (state === "PAUSED" || state === "INTERRUPTED");
  const canStop =
    session &&
    ["RECORDING", "PAUSED"].includes(session.status) &&
    !["UPLOADING", "TRANSCRIBING", "DRAFTING", "DRAFT_READY"].includes(
      state ?? "",
    );
  const recoveredEmptyStart =
    capture?.state === "FAILED" &&
    capture.failureCode === "CAPTURE_COMMAND_TIMEOUT" &&
    session?.status === "STOPPED" &&
    device?.state === "READY" &&
    device.microphoneReady === true &&
    deviceIsLive(device) &&
    device.activeEncounterId === encounterId;
  const commandTimedOut =
    capture?.failureCode === "CAPTURE_COMMAND_TIMEOUT" && !recoveredEmptyStart;
  const recoveryAction =
    session?.status === "PAUSED"
      ? "RESUME"
      : session?.status === "RECORDING"
        ? "PAUSE"
        : undefined;

  async function retryCaptureCommand() {
    if (!session || !capture || !recoveryChecked || busy) return;
    const epoch = requestEpoch.current;
    setBusy(true);
    setError(undefined);
    try {
      const [liveDevice, latest] = await Promise.all([
        getCurrentClinicalScribeCaptureDevice(),
        getClinicalScribeSessionState(encounterId),
      ]);
      if (requestEpoch.current !== epoch) return;
      if (
        !liveDevice ||
        !["READY", "BUSY"].includes(liveDevice.state) ||
        Date.now() - Date.parse(liveDevice.lastHeartbeatAt) >= 10_000 ||
        !Number.isFinite(Date.parse(liveDevice.lastHeartbeatAt)) ||
        liveDevice.activeEncounterId !== encounterId ||
        liveDevice.id !== capture.deviceId
      ) {
        setError("手机尚未连接当前患者，请扫码打开采音页并保持前台，再重试。");
        return;
      }
      if (
        latest.session?.id !== session.id ||
        latest.session.encounterId !== encounterId ||
        latest.capture?.sessionId !== session.id ||
        latest.capture.encounterId !== encounterId ||
        latest.capture.deviceId !== liveDevice.id ||
        latest.capture.failureCode !== "CAPTURE_COMMAND_TIMEOUT" ||
        latest.capture.state !== "INTERRUPTED"
      ) {
        setError("录音状态已变化，请刷新当前接诊后核对，未重试旧指令。");
        return;
      }
      const action =
        latest.session.status === "PAUSED"
          ? "RESUME"
          : latest.session.status === "RECORDING"
            ? "PAUSE"
            : undefined;
      if (!action) {
        setError(
          "本次录音已结束或同意已撤回，不能继续旧录音。请核对后重新开始。",
        );
        return;
      }
      setRecoveryChecked(false);
      await act(action, latest.session);
    } catch (requestError) {
      if (requestEpoch.current === epoch) recordError(requestError);
    } finally {
      if (requestEpoch.current === epoch) {
        actionFlightRef.current = false;
        setBusy(false);
      }
    }
  }

  return (
    <div className="v4-companion-card v4-companion-card--purple">
      <div className="v4-companion-card-header">
        <div className="v4-companion-header-left">
          <span
            className="v4-header-dot v4-header-dot--purple"
            aria-hidden="true"
          />
          <h3 aria-label="AI 辅助病历">AI 问诊录音</h3>
        </div>
        <div className="v4-recording-indicator" aria-live="polite">
          <span
            className={
              isRecording
                ? "v4-status-dot-pulse v4-pulse--red"
                : device?.state === "READY"
                  ? "v4-status-dot--green"
                  : "v4-status-dot--amber"
            }
            aria-hidden="true"
          />
          <span>
            {capture?.state === "DRAFT_READY" &&
            deviceIsLive(device) &&
            device?.microphoneReady === true &&
            !hasWorkingFacts
              ? currentDraft
                ? "未提炼到可用内容"
                : "提炼结果待核对"
              : captureLabel(capture, device)}
          </span>
          {(!deviceIsLive(device) ||
            device?.state !== "READY" ||
            device.microphoneReady !== true) && (
            <button
              className="v4-btn-qr-trigger"
              onClick={() => setShowQrModal(true)}
              title="查看手机连接二维码与链接"
              type="button"
            >
              📱 扫码
            </button>
          )}
        </div>
      </div>

      <div className="v4-companion-card-body">
        {encounterStartedAt && (
          <p>
            当前接诊开始于{" "}
            {new Date(encounterStartedAt).toLocaleString("zh-CN", {
              timeZone: "Asia/Shanghai",
            })}
            。本卡只控制这次接诊，不会自动新建就诊。
          </p>
        )}
        {onOpenNewEncounter &&
          isHistoricalEncounter &&
          (!session ||
            ["STOPPED", "CONSENT_WITHDRAWN"].includes(session.status)) && (
            <button
              type="button"
              className="v4-scribe-btn"
              onClick={onOpenNewEncounter}
            >
              本次是新就诊：重新接诊
            </button>
          )}
        {!session ||
        ["STOPPED", "CONSENT_WITHDRAWN"].includes(session.status) ? (
          <div className="remote-scribe-consent">
            {capability?.state === "READY" ? (
              <>
                <p className="v4-consent-material-text">
                  {capability.material.displayText}
                </p>
                <div className="v4-consent-checks">
                  <label className="v4-consent-checkbox-label">
                    <input
                      checked={patientChecked}
                      onChange={(event) =>
                        setPatientChecked(event.target.checked)
                      }
                      type="checkbox"
                    />
                    <span>已核对当前患者（{patientCheckLabel}）</span>
                  </label>
                  <label className="v4-consent-checkbox-label">
                    <input
                      checked={consentConfirmed}
                      onChange={(event) =>
                        setConsentConfirmed(event.target.checked)
                      }
                      type="checkbox"
                    />
                    <span>已完成告知并取得本次明确同意</span>
                  </label>
                </div>
                <div className="remote-scribe-consent__choices">
                  <label>
                    同意人
                    <select
                      onChange={(event) =>
                        setSubject(event.target.value as typeof subject)
                      }
                      value={subject}
                    >
                      <option value="PATIENT">患者本人</option>
                      <option value="LEGAL_REPRESENTATIVE">法定代理人</option>
                    </select>
                  </label>
                  <label>
                    方式
                    <select
                      onChange={(event) =>
                        setMethod(event.target.value as typeof method)
                      }
                      value={method}
                    >
                      <option value="VERBAL">口头</option>
                      <option value="WRITTEN">书面</option>
                    </select>
                  </label>
                </div>

                {session?.status === "STOPPED" && (
                  <p role="status">
                    本段已结束，就诊仍在进行。可以继续问诊，提炼记录会保留供稍后核对。
                  </p>
                )}
                <div className="v4-scribe-action-cluster">
                  <button
                    className="v4-scribe-btn v4-scribe-btn--primary"
                    disabled={!canStart}
                    onClick={() => void start()}
                    type="button"
                  >
                    {session?.status === "STOPPED" && !recoveredEmptyStart
                      ? "续问诊录音"
                      : "开始问诊录音"}
                  </button>
                  {(!deviceIsLive(device) ||
                    device?.state !== "READY" ||
                    device.microphoneReady !== true) && (
                    <button
                      className="v4-scribe-btn v4-scribe-btn--connect"
                      onClick={() => setShowQrModal(true)}
                      type="button"
                    >
                      📱 扫码连接手机麦克风
                    </button>
                  )}
                </div>
              </>
            ) : (
              <p>录音能力暂不可用。手工病历保持可用。</p>
            )}
          </div>
        ) : (
          <div className="v4-scribe-controls">
            {(canPause || canResume) && (
              <button
                className="v4-scribe-btn"
                disabled={busy}
                onClick={() => void act(canPause ? "PAUSE" : "RESUME")}
                type="button"
              >
                {canPause ? "⏸ 暂停" : "▶ 继续"}
              </button>
            )}
            {canStop && (
              <button
                className="v4-scribe-btn v4-scribe-btn--stop"
                disabled={busy}
                onClick={() => void act("STOP")}
                type="button"
              >
                ⏹ 结束本段并提炼
              </button>
            )}
            {session.status !== "CONSENT_WITHDRAWN" && (
              <button
                className="v4-scribe-btn v4-scribe-btn--withdraw"
                disabled={busy}
                onClick={() => {
                  if (
                    window.confirm(
                      "确认撤回本次录音同意并进入音频删除流程？手工病历仍可继续。",
                    )
                  ) {
                    void act("WITHDRAW_CONSENT");
                  }
                }}
                type="button"
              >
                撤回同意
              </button>
            )}
          </div>
        )}

        {historyError && <p role="alert">{historyError}</p>}
        {segments.length > 0 && (
          <details>
            <summary>本次问诊记录（最近 {segments.length} 段）</summary>
            {segments.map((segment, index) => (
              <div key={segment.id}>
                <button
                  type="button"
                  className="v4-scribe-btn"
                  disabled={
                    busy ||
                    segment.status === "CONSENT_WITHDRAWN" ||
                    ["RECORDING", "PAUSED"].includes(segment.status)
                  }
                  onClick={() => void reviewSegment(segment)}
                >
                  核对第 {index + 1} 段提炼
                </button>
                <span>
                  {segment.status === "CONSENT_WITHDRAWN"
                    ? "同意已撤回"
                    : ["RECORDING", "PAUSED"].includes(segment.status)
                      ? "录音未结束"
                      : "录音已结束 · 可核对本段结果"}
                </span>
              </div>
            ))}
          </details>
        )}
        {reviewSessionId && (
          <button
            className="v4-scribe-btn"
            type="button"
            onClick={() => {
              reviewEpochRef.current += 1;
              setReviewSessionId(undefined);
              setDraft(null);
            }}
          >
            返回当前录音
          </button>
        )}

        <details
          open={previewOpen}
          onToggle={(event) => setPreviewOpen(event.currentTarget.open)}
        >
          <summary>
            本段提炼
            {adopted ? "（已填入草稿，核对保存状态）" : "（待医生核对）"}
            {currentDraft
              ? ` · ${new Date(currentDraft.createdAt).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })}`
              : ""}
          </summary>
          <div className="v4-scribe-preview-box">
            <div className="v4-scribe-preview-title">【AI 结构化提炼提要】</div>
            <div className="v4-scribe-preview-content">
              {currentDraft ? (
                !hasWorkingFacts ? (
                  <div>
                    <p role="status">
                      未提取到可采纳的病历内容，请手动输入或补充录音。
                    </p>
                    <p>可查看本段转写原文核对后手工记录；本段未采纳。</p>
                  </div>
                ) : (
                  currentDraft.fields
                    .filter((field) => field.text.trim())
                    .map((field) => (
                      <div
                        className="remote-scribe-field"
                        key={`${field.field}:${field.sourceSpanIds.join(",")}`}
                      >
                        <p>
                          · {scribeFieldLabel(field.field)}：{field.text}
                        </p>
                        {(field.sourceSpanIds.length > 0 ||
                          field.uncertaintyPreserved) && (
                          <small>
                            {field.sourceSpanIds.length > 0
                              ? `来源片段 ${field.sourceSpanIds.join("、")}`
                              : ""}
                            {field.uncertaintyPreserved
                              ? `${field.sourceSpanIds.length > 0 ? " · " : ""}已保留不确定性`
                              : ""}
                          </small>
                        )}
                      </div>
                    ))
                )
              ) : (
                <p>完成录音和提炼后在此显示。不会生成诊断、处方或治疗方案。</p>
              )}
            </div>
          </div>
        </details>

        {selectedSession?.status === "STOPPED" &&
          selectedSession.encounterId === encounterId && (
            <RemoteClinicalScribeTranscriptPreview
              key={`${encounterId}:${selectedSession.id}`}
              encounterId={encounterId}
              sessionId={selectedSession.id}
            />
          )}

        {capture &&
          capture.activeRecordingMs >= 29 * 60 * 1_000 &&
          capture.activeRecordingMs < 30 * 60 * 1_000 && (
            <p className="scribe-capture-message" role="status">
              已接近 30 分钟上限，系统将自动结束并进入提炼。
            </p>
          )}

        <button
          className={
            adopted
              ? "v4-btn-adopt-purple v4-btn-adopt-purple--active"
              : "v4-btn-adopt-purple"
          }
          disabled={
            !hasWorkingFacts || adopted || busy || Boolean(adoptionBlockReason)
          }
          onClick={() => adopt("APPEND")}
          type="button"
        >
          {adopted
            ? "✓ 已采纳至未确认病历草稿"
            : continuation
              ? "✓ 追加到病历草稿"
              : "✓ 采纳至病历草稿"}
        </button>

        {adoptionBlockReason && <p role="status">{adoptionBlockReason}</p>}
        {currentDraft && (
          <p>本段提炼仅供核对，追加保留原文；医生确认病历前仍为草稿。</p>
        )}

        {(state === "TRANSCRIBING" ||
          state === "DRAFTING" ||
          (state === "FAILED" &&
            capture?.failureCode?.startsWith("CAPTURE_DRAFT_"))) && (
          <button
            className="v4-scribe-btn"
            disabled={busy}
            onClick={() => void retryProcessing()}
            type="button"
          >
            重试当前处理阶段
          </button>
        )}

        {error && (
          <div className="form-error" role="alert">
            {error} 手工病历仍可使用。
          </div>
        )}
        {commandTimedOut ? (
          <div className="form-error" role="alert">
            <p>
              手机未在 10
              秒内确认采音指令，录音已中断。未使用不完整音频生成提要。
            </p>
            <p>
              请在手机打开采音页，允许麦克风并保持屏幕点亮、页面在前台和网络连接；核对当前患者后再重试。手工病历仍可使用。
            </p>
            <button
              className="v4-scribe-btn v4-scribe-btn--connect"
              onClick={() => setShowQrModal(true)}
              type="button"
            >
              扫码重新连接手机
            </button>
            {recoveryAction && (
              <>
                <label>
                  <input
                    checked={recoveryChecked}
                    onChange={(event) =>
                      setRecoveryChecked(event.target.checked)
                    }
                    type="checkbox"
                  />
                  已核对当前患者，手机已打开采音页并保持前台
                </label>
                <p>
                  {recoveryAction === "PAUSE"
                    ? "先同步暂停状态，等待手机确认暂停后再点击继续。"
                    : "重试只会重新下达继续指令，请等待手机确认；不会自动采纳或提炼。"}
                </p>
                <button
                  className="v4-scribe-btn"
                  disabled={!recoveryChecked || busy}
                  onClick={() => void retryCaptureCommand()}
                  type="button"
                >
                  {recoveryAction === "PAUSE"
                    ? "先同步暂停状态"
                    : "重新下达继续指令"}
                </button>
              </>
            )}
          </div>
        ) : (
          capture?.failureCode &&
          !recoveredEmptyStart && (
            <div className="form-error" role="alert">
              {capture.failureCode.startsWith("CAPTURE_DRAFT_")
                ? "提炼未完成，原转写仍可核对。可继续手工病历、明确重试提炼，或核对同意后开始下一段录音。"
                : `失败码：${capture.failureCode}。未使用不完整音频生成提要。`}
            </div>
          )
        )}
      </div>

      {/* 手机采音端连接二维码弹窗 */}
      {showQrModal && (
        <div
          className="v4-qr-modal-overlay"
          onClick={() => setShowQrModal(false)}
        >
          <div
            aria-labelledby="qr-modal-title"
            aria-modal="true"
            className="v4-qr-modal-card"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
          >
            <div className="v4-qr-modal-header">
              <h3 id="qr-modal-title">📱 手机采音麦克风连接</h3>
              <button
                aria-label="关闭"
                className="v4-qr-modal-close"
                onClick={() => setShowQrModal(false)}
                type="button"
              >
                ✕
              </button>
            </div>
            <div className="v4-qr-modal-body">
              <div
                className="v4-qr-svg-wrapper"
                dangerouslySetInnerHTML={{ __html: qrSvg }}
              />
              <div className="v4-qr-info">
                <p className="v4-qr-guide-step">
                  <strong>第 1 步：</strong>用 Android 手机（推荐 Edge
                  浏览器）或相机扫码打开。
                </p>
                <p className="v4-qr-guide-step">
                  <strong>第 2 步：</strong>
                  登录同一医生账号，点击<strong>「启用麦克风并待命」</strong>。
                </p>
                <p className="v4-qr-guide-step">
                  <strong>第 3 步：</strong>
                  保持手机屏幕点亮在前台，电脑端将显示「手机待命」，由电脑全权控制录音。
                </p>
                <div className="v4-qr-url-box">
                  <code>{captureUrl}</code>
                  <button
                    className="v4-btn-copy-url"
                    onClick={handleCopyLink}
                    type="button"
                  >
                    {copiedLink ? "✓ 已复制" : "📋 复制链接"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
