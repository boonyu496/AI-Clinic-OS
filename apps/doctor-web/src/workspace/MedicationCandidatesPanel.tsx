import { useEffect, useRef, useState } from "react";
import {
  applyMedicationCandidate,
  requestMedicationCandidates,
  type MedicationCandidateView,
} from "../api/clinic-api";
import { candidateMayApplyToDraft } from "./candidate-apply-gate";
import {
  medicationCandidateCopy,
  medicationCandidateKindLabel,
} from "./medication-candidate-copy";
import { errorMessage } from "./ui-helpers";

export function MedicationCandidatesPanel({
  encounterId,
  onDraftApplied,
  onOpenManualPrescription,
}: {
  encounterId: string;
  onDraftApplied?: () => void;
  onOpenManualPrescription?: () => void;
}) {
  const [result, setResult] = useState<MedicationCandidateView>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [applyMessage, setApplyMessage] = useState<string>();
  const requestSeq = useRef(0);
  const activeEncounter = useRef(encounterId);
  activeEncounter.current = encounterId;

  useEffect(() => {
    requestSeq.current += 1;
    setResult(undefined);
    setError(undefined);
    setApplyMessage(undefined);
    setBusy(false);
  }, [encounterId]);

  async function requestCandidates() {
    const seq = (requestSeq.current += 1);
    const scopedEncounter = encounterId;
    setBusy(true);
    setError(undefined);
    setApplyMessage(undefined);
    setResult(undefined);
    try {
      const next = await requestMedicationCandidates(scopedEncounter);
      if (
        seq !== requestSeq.current ||
        activeEncounter.current !== scopedEncounter
      ) {
        return;
      }
      setResult(next);
    } catch (requestError) {
      if (
        seq !== requestSeq.current ||
        activeEncounter.current !== scopedEncounter
      ) {
        return;
      }
      setResult(undefined);
      setError(errorMessage(requestError));
    } finally {
      if (
        seq === requestSeq.current &&
        activeEncounter.current === scopedEncounter
      ) {
        setBusy(false);
      }
    }
  }

  async function apply(candidateId: string) {
    const seq = requestSeq.current;
    const scopedEncounter = encounterId;
    const candidate = result?.candidates.find(
      (item) => item.candidateId === candidateId,
    );
    if (!candidateMayApplyToDraft(candidate)) {
      setError("该候选不可写入草稿。已阻断或字段不完整时不会发起点选。");
      return;
    }
    setBusy(true);
    setApplyMessage(undefined);
    try {
      const applied = await applyMedicationCandidate(
        scopedEncounter,
        candidateId,
      );
      if (
        seq !== requestSeq.current ||
        activeEncounter.current !== scopedEncounter
      ) {
        return;
      }
      setApplyMessage(
        applied.signed
          ? "异常：候选不得签方。"
          : "已写入处方草稿（非正式，须医生签署）。",
      );
      onDraftApplied?.();
    } catch (requestError) {
      if (
        seq !== requestSeq.current ||
        activeEncounter.current !== scopedEncounter
      ) {
        return;
      }
      setError(errorMessage(requestError));
    } finally {
      if (
        seq === requestSeq.current &&
        activeEncounter.current === scopedEncounter
      ) {
        setBusy(false);
      }
    }
  }

  return (
    <article
      className="v4-companion-card v4-companion-card--assist"
      aria-label={medicationCandidateCopy.title}
    >
      <div className="v4-companion-card-header">
        <div className="v4-companion-header-left">
          <span className="v4-header-icon" aria-hidden="true">
            ✦
          </span>
          <h3>{medicationCandidateCopy.title}</h3>
        </div>
        <span className="v4-companion-kicker">
          {medicationCandidateCopy.kicker}
        </span>
      </div>
      <div className="v4-companion-card-body">
        <p>{medicationCandidateCopy.draftOnly}</p>
        <p>
          <button
            className="v4-btn-insert-green"
            type="button"
            onClick={() => void requestCandidates()}
            disabled={busy}
          >
            {medicationCandidateCopy.requestAction}
          </button>
        </p>
        {error ? <p role="alert">{error}</p> : null}
        {applyMessage ? <p role="status">{applyMessage}</p> : null}
        {!result && !error ? (
          <p role="status">{medicationCandidateCopy.idle}</p>
        ) : null}
        {result?.knowledgeDegraded ? (
          <p role="status">{result.abstention?.message}</p>
        ) : null}
        {result?.abstention && !result.knowledgeDegraded ? (
          <p role="status">{result.abstention.message}</p>
        ) : null}
        <div className="v4-drug-rec-list">
          {result?.candidates.map((candidate) => {
            const mayApply = candidateMayApplyToDraft(candidate);
            return (
              <div
                className={
                  mayApply
                    ? "v4-drug-rec-card"
                    : "v4-drug-rec-card v4-drug-rec-card--blocked"
                }
                key={candidate.candidateId}
              >
                <div className="v4-drug-rec-info">
                  <strong>{candidate.displayName}</strong>
                  <small>
                    {medicationCandidateKindLabel(candidate.kind)}
                    {" · "}
                    {candidate.safety.l4Overall === "BLOCKED" || !mayApply
                      ? medicationCandidateCopy.blockedAction
                      : medicationCandidateCopy.notPassed}
                    {candidate.kind !== "WESTERN_DRUG"
                      ? ` · ${medicationCandidateCopy.tcmNotL4Pass}`
                      : null}
                    {candidate.kind === "TCM_FORMULA"
                      ? ` · ${medicationCandidateCopy.formulaDraft}`
                      : null}
                  </small>
                  <small>
                    {candidate.evidence[0]?.displayLabel ??
                      candidate.evidence[0]?.sourceType ??
                      "无出处"}
                  </small>
                </div>
                <button
                  className={
                    mayApply
                      ? "v4-btn-add-mini"
                      : "v4-btn-add-mini v4-btn-add-mini--blocked"
                  }
                  type="button"
                  disabled={busy || !mayApply}
                  onClick={() => void apply(candidate.candidateId)}
                >
                  {mayApply
                    ? medicationCandidateCopy.applyAction
                    : medicationCandidateCopy.blockedAction}
                </button>
              </div>
            );
          })}
        </div>
        <p>{medicationCandidateCopy.manualEntryHint}</p>
        <button
          className="v4-btn-manual-rx"
          type="button"
          onClick={() => onOpenManualPrescription?.()}
          disabled={!onOpenManualPrescription}
        >
          {medicationCandidateCopy.manualEntryAction}
        </button>
      </div>
    </article>
  );
}

export function AcupunctureRecordUnavailableCard() {
  return (
    <article
      className="v4-companion-card"
      aria-label={medicationCandidateCopy.acupunctureTitle}
    >
      <div className="v4-companion-card-header">
        <div className="v4-companion-header-left">
          <h3>{medicationCandidateCopy.acupunctureTitle}</h3>
        </div>
      </div>
      <div className="v4-companion-card-body">
        <p role="status">{medicationCandidateCopy.acupunctureUnavailable}</p>
      </div>
    </article>
  );
}
