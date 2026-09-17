import { useRef, useState } from "react";
import {
  applyMedicationCandidate,
  requestMedicationCandidates,
  type MedicationCandidateView,
} from "../api/clinic-api";
import { medicationCandidateCopy } from "./medication-candidate-copy";
import { errorMessage } from "./ui-helpers";

export function MedicationCandidatesPanel({
  encounterId,
}: {
  encounterId: string;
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
    <article className="ai-summary-card" aria-label="请求用药候选">
      <h3>{medicationCandidateCopy.title}</h3>
      <p>{medicationCandidateCopy.draftOnly}</p>
      <p>
        <button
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
      {result?.candidates.map((candidate) => (
        <section key={candidate.candidateId}>
          <p>
            <strong>{candidate.displayName}</strong>
            {candidate.safety.l4Overall === "BLOCKED" ? " · 已阻断" : null}
            {candidate.kind !== "WESTERN_DRUG" ? (
              <> · {medicationCandidateCopy.tcmNotL4Pass}</>
            ) : null}
          </p>
          <p>
            {candidate.evidence[0]?.displayLabel ??
              candidate.evidence[0]?.sourceType ??
              "无出处"}
          </p>
          <button
            type="button"
            disabled={busy || !candidate.selectable}
            onClick={() => void apply(candidate.candidateId)}
          >
            {candidate.selectable
              ? medicationCandidateCopy.applyAction
              : medicationCandidateCopy.blockedAction}
          </button>
        </section>
      ))}
    </article>
  );
}
