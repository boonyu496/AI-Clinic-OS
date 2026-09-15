import { useEffect, useRef, useState } from "react";
import { Button, StatusBadge } from "@ai-clinic/ui";
import {
  ClinicApiError,
  generateAiDraft,
  getPendingAiDraft,
  reviewAiDraft,
  type AiDraft,
  type AiDraftCandidate,
  type EncounterSummary,
} from "../api/clinic-api";
import { errorMessage, getStableKey } from "./ui-helpers";

export function SyntheticAiDraftTool({
  encounter,
  onApply,
}: {
  encounter: EncounterSummary;
  onApply: (
    aiDraftId: string,
    expectedDraftVersion: number,
    candidate: AiDraftCandidate,
  ) => Promise<void>;
}) {
  const [syntheticNarrative, setSyntheticNarrative] = useState("");
  const [draft, setDraft] = useState<AiDraft>();
  const [candidate, setCandidate] = useState<AiDraftCandidate>();
  const [working, setWorking] = useState(false);
  const [restoring, setRestoring] = useState(true);
  const [error, setError] = useState<string>();
  const idempotencyKeys = useRef(new Map<string, string>());

  useEffect(() => {
    let active = true;
    setDraft(undefined);
    setCandidate(undefined);
    setSyntheticNarrative("");
    setError(undefined);
    setRestoring(true);

    void getPendingAiDraft(encounter.id)
      .then((pendingDraft) => {
        if (!active) return;
        if (!pendingDraft) return;
        setDraft(pendingDraft);
        setCandidate(pendingDraft.candidate);
      })
      .catch((requestError) => {
        if (!active) return;
        if (
          requestError instanceof ClinicApiError &&
          requestError.code === "AI_DRAFT_WORKFLOW_UNCONFIGURED"
        ) {
          return;
        }
        setError(`未能恢复当前接诊的 AI 候选：${errorMessage(requestError)}`);
      })
      .finally(() => {
        if (active) setRestoring(false);
      });

    return () => {
      active = false;
    };
  }, [encounter.id]);

  async function generate() {
    if (!syntheticNarrative.trim().startsWith("Synthetic test only:")) {
      setError("本阶段只允许以 Synthetic test only: 开头的合成测试数据。");
      return;
    }
    setWorking(true);
    setError(undefined);
    try {
      const generated = await generateAiDraft(
        encounter.id,
        syntheticNarrative.trim(),
        getStableKey(
          idempotencyKeys.current,
          "ai-generate",
          `ai-generate:${encounter.id}:${syntheticNarrative.trim()}`,
        ),
      );
      setDraft(generated);
      setCandidate(generated.candidate);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setWorking(false);
    }
  }

  async function review(action: "ACCEPTED" | "MODIFIED" | "REJECTED") {
    if (!draft || !candidate) return;
    setWorking(true);
    setError(undefined);
    try {
      const reviewed = await reviewAiDraft(
        encounter.id,
        draft.id,
        {
          action,
          expectedDraftVersion: draft.version,
          ...(action === "REJECTED" ? { reasonCode: "doctor_rejected" } : {}),
          ...(action === "MODIFIED" ? { modifiedCandidate: candidate } : {}),
        },
        getStableKey(
          idempotencyKeys.current,
          "ai-review",
          `ai-review:${draft.id}:${action}:${JSON.stringify(candidate)}`,
        ),
      );
      setDraft(reviewed);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setWorking(false);
    }
  }

  async function apply() {
    if (!draft || !candidate) return;
    setWorking(true);
    setError(undefined);
    try {
      await onApply(draft.id, draft.version, candidate);
      setDraft((current) =>
        current ? { ...current, reviewState: current.reviewState } : current,
      );
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setWorking(false);
    }
  }

  const reviewable = draft?.reviewState === "PENDING_REVIEW";
  const applicable =
    draft?.reviewState === "ACCEPTED" || draft?.reviewState === "MODIFIED";

  return (
    <section
      className="ai-assistant ai-assistant--synthetic-tool"
      aria-labelledby="synthetic-ai-tool-title"
    >
      <div className="ai-assistant__header">
        <div>
          <p className="eyebrow">受控合成测试工具 · 非日常医生入口</p>
          <h2 id="synthetic-ai-tool-title">合成 AI 候选</h2>
        </div>
        <StatusBadge tone="warning">仅候选 · 不会自动写入病历</StatusBadge>
      </div>
      <p className="ai-assistant__guidance">
        本工具不出现在普通医生工作台。叙述必须以 Synthetic test only: 开头。
      </p>
      <label>
        合成测试叙述
        <textarea
          disabled={working}
          onChange={(event) => setSyntheticNarrative(event.target.value)}
          placeholder="Synthetic test only: patient reports cough for two days; no medication information provided."
          rows={3}
          value={syntheticNarrative}
        />
      </label>
      <div className="ai-assistant__actions">
        <Button
          disabled={working || restoring || !syntheticNarrative.trim()}
          onClick={() => void generate()}
          type="button"
          variant="secondary"
        >
          {working
            ? "正在生成候选…"
            : restoring
              ? "正在恢复候选…"
              : "生成 AI 候选"}
        </Button>
      </div>
      {restoring && (
        <p className="ai-assistant__status" role="status">
          正在恢复当前接诊的 AI 候选…
        </p>
      )}
      {draft && candidate && (
        <div className="ai-assistant__candidate">
          <p className="ai-assistant__status" role="status">
            当前状态：
            {draft.reviewState === "PENDING_REVIEW"
              ? "等待医生审核"
              : draft.reviewState}
            。正式病历状态：blocked。
          </p>
          <label>
            候选：主诉与现病史
            <textarea
              disabled={!reviewable || working}
              onChange={(event) =>
                setCandidate({
                  ...candidate,
                  subjective: event.target.value || null,
                })
              }
              rows={3}
              value={candidate.subjective ?? ""}
            />
          </label>
          <label>
            候选：客观检查
            <textarea
              disabled={!reviewable || working}
              onChange={(event) =>
                setCandidate({
                  ...candidate,
                  objective: event.target.value || null,
                })
              }
              rows={3}
              value={candidate.objective ?? ""}
            />
          </label>
          {candidate.limitations.length > 0 && (
            <div className="ai-assistant__limitations">
              <strong>需要医生确认的限制：</strong>
              <ul>
                {candidate.limitations.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          )}
          <div className="ai-assistant__actions">
            <Button
              disabled={!reviewable || working}
              onClick={() => void review("ACCEPTED")}
              type="button"
              variant="secondary"
            >
              接受候选
            </Button>
            <Button
              disabled={!reviewable || working}
              onClick={() => void review("MODIFIED")}
              type="button"
              variant="secondary"
            >
              修改后接受
            </Button>
            <Button
              disabled={!reviewable || working}
              onClick={() => void review("REJECTED")}
              type="button"
              variant="secondary"
            >
              拒绝
            </Button>
            <Button
              disabled={!applicable || working}
              onClick={() => void apply()}
              type="button"
              variant="primary"
            >
              采纳到草稿
            </Button>
          </div>
        </div>
      )}
      {error && (
        <div className="form-error" role="alert">
          {error}
        </div>
      )}
    </section>
  );
}
