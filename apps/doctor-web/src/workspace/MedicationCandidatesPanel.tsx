import { useRef, useState } from "react";
import {
  applyMedicationCandidate,
  requestMedicationCandidates,
  type MedicationCandidateView,
} from "../api/clinic-api";
import {
  medicationCandidateCopy,
  medicationCandidateKindLabel,
} from "./medication-candidate-copy";
import { errorMessage } from "./ui-helpers";

export function MedicationCandidatesPanel({
  encounterId,
  onDraftApplied,
}: {
  encounterId: string;
  onDraftApplied?: () => void;
}) {
  const [result, setResult] = useState<MedicationCandidateView>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [applyMessage, setApplyMessage] = useState<string>();
  const requestSeq = useRef(0);

  async function requestCandidates() {
    const seq = (requestSeq.current += 1);
    setBusy(true);
    setError(undefined);
    setApplyMessage(undefined);
    setResult(undefined);
    try {
      const next = await requestMedicationCandidates(encounterId);
      if (seq !== requestSeq.current) {
        return;
      }
      setResult(next);
    } catch (requestError) {
      if (seq !== requestSeq.current) {
        return;
      }
      setResult(undefined);
      setError(errorMessage(requestError));
    } finally {
      if (seq === requestSeq.current) {
        setBusy(false);
      }
    }
  }

  async function apply(candidateId: string) {
    const seq = requestSeq.current;
    setBusy(true);
    setApplyMessage(undefined);
    try {
      const applied = await applyMedicationCandidate(encounterId, candidateId);
      if (seq !== requestSeq.current) {
        return;
      }
      setApplyMessage(
        applied.signed
          ? "异常：候选不得签方。"
          : "已写入处方草稿（非正式，须医生签署）。",
      );
      onDraftApplied?.();
    } catch (requestError) {
      if (seq !== requestSeq.current) {
        return;
      }
      setError(errorMessage(requestError));
    } finally {
      if (seq === requestSeq.current) {
        setBusy(false);
      }
    }
  }

  return (
    <article
      className="v4-companion-card v4-companion-card--green"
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
          {result?.candidates.map((candidate) => (
            <div className="v4-drug-rec-card" key={candidate.candidateId}>
              <div className="v4-drug-rec-info">
                <strong>{candidate.displayName}</strong>
                <small>
                  {medicationCandidateKindLabel(candidate.kind)}
                  {" · "}
                  {candidate.safety.l4Overall === "BLOCKED"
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
                className="v4-btn-add-mini"
                type="button"
                disabled={busy || !candidate.selectable}
                onClick={() => void apply(candidate.candidateId)}
              >
                {candidate.selectable
                  ? medicationCandidateCopy.applyAction
                  : medicationCandidateCopy.blockedAction}
              </button>
            </div>
          ))}
        </div>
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
