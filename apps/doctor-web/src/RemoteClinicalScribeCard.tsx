import { useEffect, useMemo, useRef, useState } from "react";
import {
  getClinicalScribeCapability,
  getClinicalScribeCaptureRun,
  getClinicalScribeNoteDraft,
  getClinicalScribeSessionState,
  getCurrentClinicalScribeCaptureDevice,
  finalizeClinicalScribeCapture,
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
} from "./clinical-scribe/working-note-facts";
import { generateQrSvg } from "./clinical-scribe/qr-code-svg";

function requestKey(prefix: string): string {
  return `${prefix}:${crypto.randomUUID()}`;
}

function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1_000));
  return `${String(Math.floor(totalSeconds / 60)).padStart(2, "0")}:${String(totalSeconds % 60).padStart(2, "0")}`;
}

const IDLE_CAPTURE_STATES: readonly CaptureRunView["state"][] = [
  "DRAFT_READY",
  "FAILED",
  "CONSENT_WITHDRAWN",
  "INTERRUPTED",
];

function sessionIsOpen(session: ClinicalScribeSession | null): boolean {
  return Boolean(
    session && ["RECORDING", "PAUSED"].includes(session.status),
  );
}

function isIdleCapture(state: CaptureRunView["state"] | undefined): boolean {
  return Boolean(state && IDLE_CAPTURE_STATES.includes(state));
}

function captureLabel(
  capture: CaptureRunView | null,
  device: CaptureDeviceView | null,
  session: ClinicalScribeSession | null,
): string {
  if (!device || device.state === "OFFLINE") return "手机未连接";
  if (device.state === "REVOKED") return "手机已解绑 (请重扫)";
  if (capture?.state === "INTERRUPTED" && sessionIsOpen(session)) {
    return "采音已中断";
  }
  if (capture && !isIdleCapture(capture.state)) {
    const labels: Record<string, string> = {
      STARTING: "等待手机确认",
      RECORDING: `录音中 ${formatDuration(capture.activeRecordingMs)}`,
      PAUSED: `已暂停 ${formatDuration(capture.activeRecordingMs)}`,
      UPLOADING: "上传尾片",
      TRANSCRIBING: "正在转写 (讯飞ASR)",
      DRAFTING: "正在结构化提炼 (DeepSeek)",
    };
    return labels[capture.state] ?? "处理中";
  }
  return "手机待命中";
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
}: {
  encounterId: string;
  patientCheckLabel: string;
  onConfirmAdopt: (facts: ScribeWorkingNoteFacts) => void;
}) {
  const [capability, setCapability] = useState<ClinicalScribeCapability>();
  const [device, setDevice] = useState<CaptureDeviceView | null>(null);
  const [session, setSession] = useState<ClinicalScribeSession | null>(null);
  const [capture, setCapture] = useState<CaptureRunView | null>(null);
  const [draft, setDraft] = useState<ClinicalScribeNoteDraft | null>(null);
  const draftRef = useRef<ClinicalScribeNoteDraft | null>(null);
  draftRef.current = draft;
  const [patientChecked, setPatientChecked] = useState(false);
  const [consentConfirmed, setConsentConfirmed] = useState(false);
  const [subject, setSubject] = useState<"PATIENT" | "LEGAL_REPRESENTATIVE">(
    "PATIENT",
  );
  const [method, setMethod] = useState<"VERBAL" | "WRITTEN">("VERBAL");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [adopted, setAdopted] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const actionKeys = useRef(new Map<string, string>());

  const captureUrl = useMemo(() => {
    if (typeof window !== "undefined") {
      return `${window.location.origin}/scribe-capture`;
    }
    return "https://clinic-preview.boonai.cn/scribe-capture";
  }, []);

  const qrSvg = useMemo(() => {
    return generateQrSvg(captureUrl, 160);
  }, [captureUrl]);

  useEffect(() => {
    let cancelled = false;
    setCapability(undefined);
    setSession(null);
    setCapture(null);
    setDraft(null);
    setPatientChecked(false);
    setConsentConfirmed(false);
    setError(undefined);
    setAdopted(false);
    void Promise.all([
      getClinicalScribeCapability(encounterId),
      getClinicalScribeSessionState(encounterId),
    ])
      .then(([nextCapability, state]) => {
        if (cancelled) return;
        setCapability(nextCapability);
        setSession(state.session);
        setCapture(state.capture);
      })
      .catch((requestError) => {
        if (!cancelled) setError(errorText(requestError));
      });
    return () => {
      cancelled = true;
    };
  }, [encounterId, patientCheckLabel]);

  useEffect(() => {
    let cancelled = false;
    let inFlight = false;
    let bindInFlight = false;
    let finalizeInFlight = false;
    let uploadingSince: number | undefined;
    let boundKey: string | undefined;
    const poll = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const [nextDevice, nextCapture] = await Promise.all([
          getCurrentClinicalScribeCaptureDevice(),
          session
            ? getClinicalScribeCaptureRun(encounterId, session.id)
            : Promise.resolve(null),
        ]);
        if (cancelled) return;
        setDevice(nextDevice);
        if (session) setCapture(nextCapture);
        if (
          nextCapture?.state === "UPLOADING" &&
          session?.status === "STOPPED" &&
          nextCapture.deviceId &&
          !finalizeInFlight
        ) {
          uploadingSince ??= Date.now();
          if (Date.now() - uploadingSince >= 8_000) {
            finalizeInFlight = true;
            try {
              const done = await finalizeClinicalScribeCapture({
                encounterId,
                sessionId: nextCapture.sessionId,
                deviceId: nextCapture.deviceId,
              });
              if (!cancelled) setCapture(done);
            } catch (requestError) {
              if (!cancelled) setError(errorText(requestError));
            } finally {
              finalizeInFlight = false;
            }
          }
        } else if (nextCapture?.state !== "UPLOADING") {
          uploadingSince = undefined;
        }
        if (
          nextCapture?.state === "DRAFT_READY" &&
          nextCapture.sessionId === session?.id &&
          draftRef.current?.sessionId !== nextCapture.sessionId
        ) {
          const nextDraft = await getClinicalScribeNoteDraft(
            encounterId,
            nextCapture.sessionId,
          );
          if (!cancelled) {
            draftRef.current = nextDraft;
            setDraft(nextDraft);
          }
        }
        const live =
          nextDevice &&
          nextDevice.state !== "OFFLINE" &&
          nextDevice.state !== "REVOKED"
            ? nextDevice
            : null;
        const liveKey = live
          ? `${live.id}:${encounterId}:${patientCheckLabel}`
          : "";
        if (
          live &&
          live.activeEncounterId === encounterId &&
          live.activePatientLabel === patientCheckLabel
        ) {
          boundKey = liveKey;
        }
        if (live && boundKey !== liveKey && !bindInFlight) {
          bindInFlight = true;
          try {
            const bound = await setActiveClinicalScribeEncounter({
              encounterId,
              patientLabel: patientCheckLabel,
            });
            if (cancelled) return;
            if (bound) {
              boundKey = `${bound.id}:${encounterId}:${patientCheckLabel}`;
              setDevice(bound);
            }
          } catch (requestError) {
            if (!cancelled) setError(errorText(requestError));
          } finally {
            bindInFlight = false;
          }
        }
      } catch (requestError) {
        if (!cancelled) setError(errorText(requestError));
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
  }, [encounterId, patientCheckLabel, session]);

  const isDeviceOnline = Boolean(
    device && device.state !== "REVOKED" && device.state !== "OFFLINE",
  );
  const hasActiveRunInThisEncounter = Boolean(
    capture && !isIdleCapture(capture.state),
  );
  const isDeviceReady = Boolean(isDeviceOnline && !hasActiveRunInThisEncounter);

  function resetToIdle() {
    setError(undefined);
    setCapture(null);
    setSession(null);
    setDraft(null);
    setAdopted(false);
  }

  async function start() {
    if (
      capability?.state !== "READY" ||
      !capability.material ||
      !device ||
      !isDeviceReady
    )
      return;
    setBusy(true);
    setError(undefined);
    setAdopted(false);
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
      draftRef.current = null;
      setDraft(null);
      setSession(next);
      setCapture(await getClinicalScribeCaptureRun(encounterId, next.id));
    } catch (requestError) {
      setError(errorText(requestError));
    } finally {
      setBusy(false);
    }
  }

  async function act(action: ClinicalScribeAction) {
    if (!session) return;
    setBusy(true);
    setError(undefined);
    const identity = `${session.id}:${session.version}:${action}`;
    const key =
      actionKeys.current.get(identity) ??
      requestKey(`remote-scribe-${action.toLowerCase()}`);
    actionKeys.current.set(identity, key);
    try {
      const next = await transitionClinicalScribeSession({
        encounterId,
        sessionId: session.id,
        action,
        expectedVersion: session.version,
        idempotencyKey: key,
      });
      setSession(next);
      setCapture(await getClinicalScribeCaptureRun(encounterId, next.id));
    } catch (requestError) {
      setError(errorText(requestError));
    } finally {
      setBusy(false);
    }
  }

  function adopt() {
    if (!draft) return;
    onConfirmAdopt(scribeWorkingFactsFromDraft(draft));
    setAdopted(true);
  }

  async function retryProcessing() {
    if (!capture) return;
    setBusy(true);
    setError(undefined);
    try {
      setCapture(
        await finalizeClinicalScribeCapture({
          encounterId,
          sessionId: capture.sessionId,
          deviceId: capture.deviceId,
        }),
      );
    } catch (requestError) {
      setError(errorText(requestError));
    } finally {
      setBusy(false);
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
    isDeviceReady &&
    patientChecked &&
    consentConfirmed &&
    !busy &&
    (!session || ["STOPPED", "CONSENT_WITHDRAWN"].includes(session.status));
  const state = capture?.state;
  const isRecording = state === "RECORDING";
  const isProcessing =
    state === "UPLOADING" ||
    state === "TRANSCRIBING" ||
    state === "DRAFTING";
  const captureInFlight = Boolean(capture && !isIdleCapture(capture.state));
  const showIdleConsent =
    !captureInFlight &&
    (!session || ["STOPPED", "CONSENT_WITHDRAWN"].includes(session.status));
  const canPause = isRecording;
  const canResume = state === "PAUSED" || state === "INTERRUPTED";
  const canStop =
    session &&
    ["RECORDING", "PAUSED"].includes(session.status) &&
    !["UPLOADING", "TRANSCRIBING", "DRAFTING", "DRAFT_READY"].includes(
      state ?? "",
    );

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
                : isProcessing
                  ? "v4-status-dot-pulse v4-pulse--purple"
                  : isDeviceReady
                    ? "v4-status-dot--green"
                    : state === "FAILED" ||
                        (state === "INTERRUPTED" && sessionIsOpen(session))
                      ? "v4-status-dot--red"
                      : "v4-status-dot--amber"
            }
            aria-hidden="true"
          />
          <span>{captureLabel(capture, device, session)}</span>
          <button
            className="v4-btn-qr-trigger"
            onClick={() => setShowQrModal(true)}
            title="查看手机连接二维码与链接"
            type="button"
          >
            📱 扫码
          </button>
        </div>
      </div>

      <div className="v4-companion-card-body">
        {showIdleConsent ? (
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

                <div className="v4-scribe-action-cluster">
                  <button
                    className="v4-scribe-btn v4-scribe-btn--primary"
                    disabled={!canStart}
                    onClick={() => void start()}
                    title={
                      !isDeviceReady
                        ? "手机麦克风未在线或未就绪，请在手机端打开页面待命"
                        : undefined
                    }
                    type="button"
                  >
                    开始问诊录音
                  </button>
                  {!isDeviceReady && (
                    <button
                      className="v4-scribe-btn v4-scribe-btn--connect"
                      onClick={() => setShowQrModal(true)}
                      type="button"
                    >
                      📱 扫码连接手机麦克风
                    </button>
                  )}
                </div>

                {!isDeviceReady && (
                  <div
                    style={{
                      fontSize: "12px",
                      color: "#b45309",
                      marginTop: "6px",
                      lineHeight: "1.4",
                    }}
                  >
                    {!device ? (
                      <span>
                        ⚠️ 尚未连接手机：请点击上方【📱
                        扫码连接手机麦克风】完成配对。
                      </span>
                    ) : device.state === "OFFLINE" ? (
                      <span>
                        ⚠️ 手机已离线或锁屏（超过 6
                        秒无心跳）：请在手机端点亮屏幕打开待命页面。
                      </span>
                    ) : device.state === "REVOKED" ? (
                      <span>
                        ⚠️ 手机采音设备已解绑：请重新扫码连接。
                      </span>
                    ) : null}
                  </div>
                )}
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
                ⏹ 结束并提炼
              </button>
            )}
            {session && session.status !== "CONSENT_WITHDRAWN" && (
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

        <div className="v4-scribe-preview-box">
          <div
            className="v4-scribe-preview-title"
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <span>【AI 结构化提炼提要】</span>
            {draft && state === "DRAFT_READY" && (
              <span
                style={{
                  fontSize: "11px",
                  color: "#16a34a",
                  fontWeight: "bold",
                }}
              >
                ✓ 草稿已就绪
              </span>
            )}
            {isProcessing && (
              <span
                style={{
                  fontSize: "11px",
                  color: "#7c3aed",
                  fontWeight: "bold",
                }}
              >
                ⚡ 正在处理中...
              </span>
            )}
          </div>
          <div className="v4-scribe-preview-content">
            {state === "FAILED" || state === "INTERRUPTED" ? (
              <p style={{ color: "#b91c1c" }}>
                本次问诊录音未完成，未生成有效病历提炼草稿。您可点击下方【🔄
                重置重新录音】或继续手工书写病历。
              </p>
            ) : state === "TRANSCRIBING" ? (
              <p style={{ color: "#4338ca" }}>
                🔄 讯飞 ASR 正在转写医患语音对话，请稍候...
              </p>
            ) : state === "DRAFTING" ? (
              <p style={{ color: "#6b21a8" }}>
                🤖 DeepSeek 正在基于转写文本提取主诉、现病史与初步建议...
              </p>
            ) : isRecording ? (
              <p style={{ color: "#047857" }}>
                🎙️ 正在录音接诊中（手机远程麦克风收音中）。问诊完毕后请点击上方【⏹
                结束并提炼】。
              </p>
            ) : draft && state === "DRAFT_READY" ? (
              draft.fields.map((field) => (
                <div
                  className="remote-scribe-field"
                  key={`${field.field}:${field.sourceSpanIds.join(",")}`}
                >
                  <p>
                    · {scribeFieldLabel(field.field)}：{field.text}
                  </p>
                  <small>
                    来源片段 {field.sourceSpanIds.join("、") || "未提供"}
                    {field.uncertaintyPreserved ? " · 已保留不确定性" : ""}
                  </small>
                </div>
              ))
            ) : (
              <p>
                完成录音和提炼后在此显示。不会自动开立诊断或处方，由医生审核确认。
              </p>
            )}
          </div>
        </div>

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
          disabled={!draft || state !== "DRAFT_READY" || adopted}
          onClick={adopt}
          type="button"
        >
          {adopted ? "✓ 已采纳至未确认病历草稿" : "✓ 采纳至病历草稿"}
        </button>

        {(state === "UPLOADING" ||
          state === "TRANSCRIBING" ||
          state === "DRAFTING") && (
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

        {capture?.failureCode && (
          <div
            style={{
              padding: "10px 12px",
              background: "#fffbeb",
              border: "1px solid #fcd34d",
              borderRadius: "8px",
              marginTop: "8px",
              fontSize: "12px",
              color: "#92400e",
              lineHeight: "1.5",
            }}
            role="alert"
          >
            <div
              style={{
                fontWeight: "bold",
                marginBottom: "4px",
                display: "flex",
                alignItems: "center",
                gap: "4px",
              }}
            >
              <span>⚠️</span>
              <span>
                {capture.failureCode === "CAPTURE_AUDIO_INCOMPLETE"
                  ? "未采集到有效声音"
                  : capture.failureCode === "CAPTURE_COMMAND_TIMEOUT"
                    ? "手机响应超时"
                    : capture.failureCode === "CAPTURE_DEVICE_OFFLINE"
                      ? "手机已断开连接"
                      : "采音处理未完成"}
              </span>
            </div>
            <p style={{ margin: "0 0 6px 0" }}>
              {capture.failureCode === "CAPTURE_AUDIO_INCOMPLETE"
                ? "本次采音未检测到有效语音数据（有效录音时长为 0 秒或手机未正常收音）。为保证病历真实性，系统未生成草稿。请点亮手机屏幕后重新录音，或使用手工病历。"
                : capture.failureCode === "CAPTURE_COMMAND_TIMEOUT"
                  ? "手机端未在 10 秒内确认控制指令（可能手机已息屏或断开）。请保持手机屏幕常亮在前台后重试。"
                  : capture.failureCode === "CAPTURE_DEVICE_OFFLINE"
                    ? "手机端已离线超过 10 秒。请在手机端重新打开页面待命。"
                    : "录音处理遇到异常，未生成草稿。手工病历保持可用。"}
            </p>
            <button
              onClick={resetToIdle}
              style={{
                padding: "4px 10px",
                background: "#fef3c7",
                border: "1px solid #f59e0b",
                borderRadius: "4px",
                color: "#78350f",
                fontWeight: "600",
                cursor: "pointer",
              }}
              type="button"
            >
              🔄 重置并准备重新录音
            </button>
          </div>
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
                  <strong>第 1 步：</strong>
                  用 Android 手机（推荐 Edge 浏览器）或相机扫码打开。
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
