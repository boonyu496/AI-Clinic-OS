import { useEffect, useState } from "react";
import {
  getKnowledgeRelease,
  listKnowledgeReleases,
  publishKnowledgeRelease,
  reviewKnowledgeRelease,
  type KnowledgeReleaseDetailView,
  type KnowledgeReleaseSummary,
} from "../api/clinic-api";
import { errorMessage } from "./ui-helpers";
import {
  isKnowledgeWriteOutcomeUnknown,
  knowledgeWriteLanded,
  knowledgeWriteUnknownMessage,
  type KnowledgePendingWrite,
} from "./knowledge-review-write";
import { ClinicFormulaAuthoringPanel } from "./ClinicFormulaAuthoringPanel";

function lifecycleLabel(release: KnowledgeReleaseSummary): string {
  if (release.status === "ACTIVE") {
    return "已发布为本诊所参考（不是平台公开，不是 L4）";
  }
  if (release.reviewStatus === "APPROVED") {
    return "已审核，待发布";
  }
  if (release.reviewStatus === "REJECTED") {
    return "已拒绝";
  }
  return "待审核草稿";
}

export function KnowledgeReviewPanel() {
  const [releases, setReleases] = useState<KnowledgeReleaseSummary[]>();
  const [detail, setDetail] = useState<KnowledgeReleaseDetailView>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [pendingWrite, setPendingWrite] = useState<KnowledgePendingWrite>();
  const [pendingNotSeen, setPendingNotSeen] = useState(false);
  const [authoringLocked, setAuthoringLocked] = useState(false);

  async function refreshList() {
    const result = await listKnowledgeReleases();
    setReleases(result.releases);
    setError(undefined);
  }

  useEffect(() => {
    let active = true;
    void listKnowledgeReleases()
      .then((result) => {
        if (!active) return;
        setReleases(result.releases);
        setError(undefined);
      })
      .catch((requestError) => {
        if (!active) return;
        setError(errorMessage(requestError));
      });
    return () => {
      active = false;
    };
  }, []);

  async function openRelease(releaseId: string) {
    setBusy(true);
    try {
      const next = await getKnowledgeRelease(releaseId);
      setDetail(next);
      if (!pendingWrite) {
        setError(undefined);
      }
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setBusy(false);
    }
  }

  function captureUnknownWrite(
    pending: KnowledgePendingWrite,
    requestError: unknown,
  ) {
    setPendingWrite(pending);
    setPendingNotSeen(false);
    setError(
      requestError instanceof Error &&
        isKnowledgeWriteOutcomeUnknown(requestError)
        ? knowledgeWriteUnknownMessage(pending.auditId)
        : errorMessage(requestError),
    );
  }

  async function decide(decision: "APPROVE" | "REJECT") {
    if (!detail || pendingWrite) return;
    const auditId = crypto.randomUUID();
    setBusy(true);
    try {
      await reviewKnowledgeRelease(detail.release.id, decision, auditId);
      await refreshList();
      await openRelease(detail.release.id);
    } catch (requestError) {
      if (isKnowledgeWriteOutcomeUnknown(requestError)) {
        captureUnknownWrite(
          {
            action: "REVIEW",
            releaseId: detail.release.id,
            auditId,
            decision,
          },
          requestError,
        );
      } else {
        setError(errorMessage(requestError));
      }
    } finally {
      setBusy(false);
    }
  }

  async function publish() {
    if (!detail || pendingWrite) return;
    const auditId = crypto.randomUUID();
    setBusy(true);
    try {
      await publishKnowledgeRelease(detail.release.id, auditId);
      await refreshList();
      await openRelease(detail.release.id);
    } catch (requestError) {
      if (isKnowledgeWriteOutcomeUnknown(requestError)) {
        captureUnknownWrite(
          {
            action: "PUBLISH",
            releaseId: detail.release.id,
            auditId,
          },
          requestError,
        );
      } else {
        setError(errorMessage(requestError));
      }
    } finally {
      setBusy(false);
    }
  }

  async function reconcilePending() {
    if (!pendingWrite) return;
    setBusy(true);
    try {
      const next = await getKnowledgeRelease(pendingWrite.releaseId);
      setDetail(next);
      const listed = await listKnowledgeReleases();
      setReleases(listed.releases);
      if (knowledgeWriteLanded(pendingWrite, next.release)) {
        setPendingWrite(undefined);
        setPendingNotSeen(false);
        setError(undefined);
      } else {
        setPendingNotSeen(true);
        setError(
          `只读核对仍未见操作 ID ${pendingWrite.auditId} 的提交。请人工处理；确认未见提交前不要换新操作 ID。手工病历和开方仍可用。`,
        );
      }
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setBusy(false);
    }
  }

  function acknowledgeUnsubmitted() {
    if (!pendingWrite || !pendingNotSeen) return;
    const auditId = pendingWrite.auditId;
    setPendingWrite(undefined);
    setPendingNotSeen(false);
    setError(
      `已确认未见操作 ID ${auditId} 的提交，可以开始新的审核或发布。请自行留存该 ID 备查。`,
    );
  }

  const writesLocked = Boolean(pendingWrite) || authoringLocked;
  const canReview =
    detail?.release.status === "STAGED" &&
    detail.release.reviewStatus === "DRAFT";
  const canPublish =
    detail?.release.status === "STAGED" &&
    detail.release.reviewStatus === "APPROVED";

  return (
    <article className="ai-summary-card" aria-label="知识审核">
      <h2>知识审核</h2>
      <p>
        导入批次仍是草稿，必须先审核再发布。发布只对本诊所生效，不是平台公开知识，也不是
        L4 用药候选。签署与发药仍走正式路径。
      </p>
      {error ? <p role="alert">{error}</p> : null}
      {pendingWrite ? (
        <p>
          <button
            type="button"
            onClick={() => void reconcilePending()}
            disabled={busy}
          >
            核对批次状态
          </button>
          {pendingNotSeen ? (
            <>
              {" "}
              <button
                type="button"
                onClick={acknowledgeUnsubmitted}
                disabled={busy}
              >
                确认未见提交后再操作
              </button>
            </>
          ) : null}
        </p>
      ) : null}
      {!releases && !error ? (
        <p role="status">正在读取待审核知识批次…</p>
      ) : null}
      {releases?.length === 0 ? (
        <p role="status">
          本诊所暂无待审核或已审核的知识批次。请继续手工病历和开方。
        </p>
      ) : null}
      {releases?.map((release) => (
        <p key={release.id}>
          <button
            type="button"
            onClick={() => void openRelease(release.id)}
            disabled={busy}
          >
            {release.title} · {lifecycleLabel(release)}
          </button>
        </p>
      ))}
      {detail ? (
        <section aria-label="批次身份行">
          <h3>
            {detail.release.title} · {lifecycleLabel(detail.release)}
          </h3>
          <p>
            只展示编码与名称，不展示古籍原文或说明书正文。行数{" "}
            {detail.release.rowCount}。
          </p>
          <ul>
            {detail.identityRows.map((row) => (
              <li key={`${row.kind}:${row.code}`}>
                {row.kind} · {row.code} · {row.displayName}
              </li>
            ))}
          </ul>
          <p>
            <button
              type="button"
              onClick={() => void decide("APPROVE")}
              disabled={busy || writesLocked || !canReview}
            >
              审核通过
            </button>{" "}
            <button
              type="button"
              onClick={() => void decide("REJECT")}
              disabled={busy || writesLocked || !canReview}
            >
              审核拒绝
            </button>{" "}
            <button
              type="button"
              onClick={() => void publish()}
              disabled={busy || writesLocked || !canPublish}
            >
              发布为本诊所参考
            </button>
          </p>
        </section>
      ) : null}
      <ClinicFormulaAuthoringPanel
        locked={Boolean(pendingWrite)}
        onCreated={refreshList}
        onLockChange={setAuthoringLocked}
      />
    </article>
  );
}
