import { Button } from "@ai-clinic/ui";
import { useEffect, useRef, useState } from "react";
import {
  deleteClinicalScribeAudio,
  generateClinicalScribeNoteDraft,
  getClinicalScribeCapability,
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

export function ClinicalScribePanel({ encounterId }: { encounterId: string }) {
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
  const [recordedDurationMs, setRecordedDurationMs] = useState(1_000);
  const [audioUploaded, setAudioUploaded] = useState(false);

  useEffect(() => {
    let active = true;
    setCapability(undefined);
    setSession(null);
    setTranscript(null);
    setNoteDraft(null);
    setState("loading");
    setError(undefined);
    setConfirmed(false);
    startRequestKey.current = requestKey("clinical-scribe-start");
    actionRequestKeys.current.clear();
    audioUploadRequestKeys.current.clear();
    setAudioUploaded(false);

    void getClinicalScribeCapability(encounterId)
      .then(async (nextCapability) => {
        const nextSession =
          nextCapability.state === "READY"
            ? await getClinicalScribeSession(encounterId)
            : null;
        let nextTranscript: ClinicalScribeTranscript | null = null;
        if (nextSession?.status === "STOPPED") {
          try {
            nextTranscript = await getClinicalScribeTranscript(
              encounterId,
              nextSession.id,
            );
          } catch {
            nextTranscript = null;
          }
        }
        if (!active) return;
        setCapability(nextCapability);
        setSession(nextSession);
        setTranscript(nextTranscript);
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

  async function start(): Promise<void> {
    if (!capability || capability.state !== "READY" || !confirmed) return;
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
      }
      setSession(next);
      setAudioUploaded(false);
      setConfirmed(false);
    } catch (requestError) {
      stream?.getTracks().forEach((track) => track.stop());
      setError(errorText(requestError));
    } finally {
      setBusy(false);
    }
  }

  async function transition(action: ClinicalScribeAction): Promise<void> {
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
      if (action === "PAUSE") recorderRef.current?.pause();
      if (action === "RESUME") recorderRef.current?.resume();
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
          fileName: `${next.id}.webm`,
          idempotencyKey: uploadKey,
        });
        audioUploadRequestKeys.current.delete(next.id);
        setRecordedDurationMs(recording.durationMs);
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
    } catch (requestError) {
      setError(errorText(requestError));
    } finally {
      setBusy(false);
    }
  }

  async function transcribe(): Promise<void> {
    if (!session || session.status !== "STOPPED") return;
    setBusy(true);
    setError(undefined);
    try {
      const next = await transcribeClinicalScribeSession({
        encounterId,
        sessionId: session.id,
        idempotencyKey: requestKey("clinical-scribe-transcribe"),
        durationMs: recordedDurationMs,
        contentType: "audio/webm",
      });
      setTranscript(next);
    } catch (requestError) {
      setError(`${errorText(requestError)} 请继续手工病历。`);
    } finally {
      setBusy(false);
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
    const blob = new Blob(audioChunksRef.current, {
      type: recorder.mimeType.split(";")[0] || "audio/webm",
    });
    recorderRef.current = undefined;
    streamRef.current = undefined;
    return {
      blob,
      durationMs: Math.max(
        1_000,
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

  async function generateDraft(): Promise<void> {
    if (!session) return;
    setBusy(true);
    setError(undefined);
    try {
      const next = await generateClinicalScribeNoteDraft({
        encounterId,
        sessionId: session.id,
        idempotencyKey: requestKey("clinical-scribe-note-draft"),
      });
      setNoteDraft(next);
    } catch (requestError) {
      setError(`${errorText(requestError)} 请继续手工病历。`);
    } finally {
      setBusy(false);
    }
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

  return (
    <section aria-labelledby="clinical-scribe-title" className="scribe-card">
      <header className="scribe-card__header">
        <div>
          <p className="eyebrow">录音安全</p>
          <h2 id="clinical-scribe-title">问诊录音</h2>
        </div>
        <strong className="scribe-card__state" role="status">
          {state === "loading" && "○ 正在核对授权与存储"}
          {state === "error" && "! 不可用"}
          {state === "ready" && !session && "○ 未开始"}
          {state === "ready" && session && `● ${statusLabel(session)}`}
        </strong>
      </header>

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

      {state === "ready" && capability?.state === "READY" && !session && (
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
          <Button
            disabled={!confirmed || busy}
            onClick={() => void start()}
            type="button"
            variant="primary"
          >
            开始录音
          </Button>
        </div>
      )}

      {state === "ready" && session && (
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
          <div className="scribe-session__actions">
            {session.status === "RECORDING" && (
              <Button
                disabled={busy}
                onClick={() => void transition("PAUSE")}
                type="button"
                variant="secondary"
              >
                暂停
              </Button>
            )}
            {session.status === "PAUSED" && (
              <Button
                disabled={busy}
                onClick={() => void transition("RESUME")}
                type="button"
                variant="secondary"
              >
                继续
              </Button>
            )}
            {(session.status === "RECORDING" ||
              session.status === "PAUSED") && (
              <Button
                disabled={busy}
                onClick={() => void transition("STOP")}
                type="button"
                variant="secondary"
              >
                停止
              </Button>
            )}
            {session.status === "STOPPED" &&
              session.storageState !== "DELETED" && (
                <Button
                  disabled={busy}
                  onClick={() => void deleteAudio()}
                  type="button"
                  variant="secondary"
                >
                  销毁音频
                </Button>
              )}
            {session.status !== "CONSENT_WITHDRAWN" && (
              <Button
                disabled={busy}
                onClick={() => void transition("WITHDRAW_CONSENT")}
                type="button"
                variant="secondary"
              >
                撤回同意并删除
              </Button>
            )}
          </div>
          {session.status === "STOPPED" && !transcript && (
            <Button
              disabled={busy}
              onClick={() => void transcribe()}
              type="button"
              variant="secondary"
            >
              生成转写
            </Button>
          )}
          {session.status === "STOPPED" &&
            !audioUploaded &&
            session.storageState !== "DELETED" && (
              <p className="scribe-card__alert" role="status">
                浏览器尚未上传可转写音频；请继续手工病历。
              </p>
            )}
          {transcript && (
            <div className="scribe-transcript">
              <h3>转写原文</h3>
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
              <Button
                disabled={busy}
                onClick={() => void generateDraft()}
                type="button"
                variant="secondary"
              >
                生成病历草稿
              </Button>
            </div>
          )}
          {noteDraft && (
            <div className="scribe-note-draft">
              <p role="status">AI 工作层草稿：DRAFT_AI_GENERATED，尚未确认。</p>
              {noteDraft.fields.map((field) => (
                <p key={field.field}>
                  {field.field}：{field.text}
                </p>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
