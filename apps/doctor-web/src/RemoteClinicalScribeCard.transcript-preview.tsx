import { useEffect, useRef, useState } from "react";
import {
  getClinicalScribeTranscript,
  type ClinicalScribeTranscript,
} from "./api/clinic-api";

/** Explicit scoped, audited read. Keep transcription out of browser storage and adoption. */
export function RemoteClinicalScribeTranscriptPreview({
  encounterId,
  sessionId,
}: {
  encounterId: string;
  sessionId: string;
}) {
  const [transcript, setTranscript] =
    useState<ClinicalScribeTranscript | null>();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const epoch = useRef(0);
  useEffect(() => {
    epoch.current += 1;
    setTranscript(undefined);
    setOpen(false);
    setLoading(false);
    setError(undefined);
    return () => {
      epoch.current += 1;
    };
  }, [encounterId, sessionId]);

  async function read() {
    if (loading) return;
    const requestEpoch = ++epoch.current;
    setLoading(true);
    setOpen(false);
    setTranscript(undefined);
    setError(undefined);
    try {
      const result = await getClinicalScribeTranscript(encounterId, sessionId);
      if (epoch.current !== requestEpoch) return;
      if (
        result &&
        (result.encounterId !== encounterId || result.sessionId !== sessionId)
      ) {
        setError("转写与当前录音不匹配，请刷新后核对。");
        return;
      }
      setTranscript(result);
      setOpen(true);
    } catch {
      if (epoch.current === requestEpoch)
        setError("本段转写暂不可读取，请稍后重试；手工病历仍可使用。");
    } finally {
      if (epoch.current === requestEpoch) setLoading(false);
    }
  }

  return (
    <div className="v4-scribe-preview-box">
      <button
        type="button"
        className="v4-scribe-btn"
        disabled={loading}
        onClick={() => void read()}
      >
        {loading ? "正在读取本段转写…" : "查看本段转写原文"}
      </button>
      {error && <p role="alert">{error}</p>}
      {open && (
        <div>
          <p>
            原始转写供医生核对；说话人未识别或听辨不确定时，请勿直接作为已确认事实。
          </p>
          {!transcript?.spans.length ? (
            <p role="status">本段暂无可读取的转写，请继续手工记录。</p>
          ) : (
            transcript.spans.map((span) => (
              <div key={span.id} className="remote-scribe-field">
                <small>
                  来源片段 {span.id} ·{" "}
                  {span.speaker === "UNKNOWN"
                    ? "说话人未识别"
                    : span.speaker === "PATIENT"
                      ? "患者"
                      : "医生"}
                  {span.uncertainty !== "NONE" ? " · 听辨不确定，待核对" : ""}
                </small>
                <p>{span.originalText}</p>
                {span.revisedText !== span.originalText && (
                  <p>医生修订：{span.revisedText}</p>
                )}
              </div>
            ))
          )}
          <button
            type="button"
            className="v4-scribe-btn"
            onClick={() => {
              epoch.current += 1;
              setOpen(false);
              setTranscript(undefined);
            }}
          >
            关闭转写原文
          </button>
        </div>
      )}
    </div>
  );
}
