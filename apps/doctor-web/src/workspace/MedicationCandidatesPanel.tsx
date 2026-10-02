import { useEffect, useRef, useState } from "react";
import {
  applyMedicationCandidate,
  getPrescriptionDraft,
  lookupMedicationCandidateApplyReceipt,
  requestMedicationCandidates,
  type MedicationCandidateView,
} from "../api/clinic-api";
import {
  blockedDraftWriteReason,
  encounterDraftWriteCopy,
  getEncounterDraftWriteGate,
  isDefiniteDraftWriteRejection,
  l4ApplyOperationKey,
} from "../api/encounter-draft-write-gate";
import { candidateMayApplyToDraft } from "./candidate-apply-gate";
import {
  medicationCandidateCopy,
  medicationCandidateKindLabel,
} from "./medication-candidate-copy";
import { errorMessage } from "./ui-helpers";
import { useEncounterDraftWriteGate } from "./use-encounter-draft-write-gate";

export function MedicationCandidatesPanel({
  encounterId,
  onDraftApplied,
  onOpenManualPrescription,
  formalPrescriptionSigned = false,
}: {
  encounterId: string;
  onDraftApplied?: () => void;
  onOpenManualPrescription?: () => void;
  formalPrescriptionSigned?: boolean;
}) {
  const [result, setResult] = useState<MedicationCandidateView>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [applyMessage, setApplyMessage] = useState<string>();
  const requestSeq = useRef(0);
  const activeEncounter = useRef(encounterId);
  const applyKeysRef = useRef(new Map<string, string>());
  activeEncounter.current = encounterId;
  const writeGate = useEncounterDraftWriteGate(encounterId);
  const writeLocked = Boolean(writeGate);

  useEffect(() => {
    requestSeq.current += 1;
    setResult(undefined);
    setError(undefined);
    setApplyMessage(undefined);
    setBusy(false);
    applyKeysRef.current = new Map();
  }, [encounterId]);

  function applyOperationKey(candidateId: string): string {
    const locked = getEncounterDraftWriteGate(encounterId);
    if (locked?.kind === "l4-apply") {
      return locked.operationKey;
    }
    const existing = applyKeysRef.current.get(candidateId);
    if (existing) return existing;
    const nonce =
      globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(16)}`;
    const key = l4ApplyOperationKey(encounterId, candidateId, nonce);
    applyKeysRef.current.set(candidateId, key);
    return key;
  }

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
    const blocked = blockedDraftWriteReason(scopedEncounter);
    if (blocked) {
      setError(blocked);
      return;
    }
    const operationKey = applyOperationKey(candidateId);
    setBusy(true);
    setApplyMessage(undefined);
    try {
      const current = await getPrescriptionDraft(scopedEncounter).catch(() => ({
        prescription: null,
      }));
      const expectedVersion = current.prescription?.version ?? 0;
      await applyMedicationCandidate(
        scopedEncounter,
        candidateId,
        operationKey,
        expectedVersion,
      );
      if (
        seq !== requestSeq.current ||
        activeEncounter.current !== scopedEncounter
      ) {
        return;
      }
      applyKeysRef.current.delete(candidateId);
      setApplyMessage("已写入处方草稿（非正式，须医生签署）。");
      onDraftApplied?.();
    } catch (requestError) {
      if (
        seq !== requestSeq.current ||
        activeEncounter.current !== scopedEncounter
      ) {
        return;
      }
      if (isDefiniteDraftWriteRejection(requestError)) {
        applyKeysRef.current.delete(candidateId);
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

  async function reconcileOriginalApply() {
    const gate = getEncounterDraftWriteGate(encounterId);
    if (!gate) return;
    setBusy(true);
    try {
      const lookedUp = await lookupMedicationCandidateApplyReceipt(
        encounterId,
        gate.operationKey,
      );
      if (lookedUp.receipt.status === "OUTCOME_UNKNOWN") {
        setError(
          `${encounterDraftWriteCopy.reconcileUnchanged} 原操作 ${gate.operationKey}。提交结果不明，请按原键对账。`,
        );
        return;
      }
      await getPrescriptionDraft(encounterId);
      setError(
        `${encounterDraftWriteCopy.reconcileUnchanged} 原操作 ${gate.operationKey}。`,
      );
    } catch (requestError) {
      const status =
        requestError &&
        typeof requestError === "object" &&
        "status" in requestError
          ? Number((requestError as { status?: number }).status)
          : undefined;
      setError(
        `${status === 404 ? encounterDraftWriteCopy.reconcileUnchanged : encounterDraftWriteCopy.reconcileFailed} 原操作 ${gate.operationKey}。`,
      );
    } finally {
      setBusy(false);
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
          {formalPrescriptionSigned
            ? medicationCandidateCopy.signedKicker
            : medicationCandidateCopy.kicker}
        </span>
      </div>
      <div className="v4-companion-card-body">
        {formalPrescriptionSigned ? (
          <p id="medication-candidate-formal-note" role="status">
            {medicationCandidateCopy.signedNote}
          </p>
        ) : (
          <p>{medicationCandidateCopy.draftOnly}</p>
        )}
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
        {writeGate ? (
          <>
            <p role="alert">{blockedDraftWriteReason(encounterId)}</p>
            <p role="status">{encounterDraftWriteCopy.paperContinuity}</p>
            <p role="status">{encounterDraftWriteCopy.liveRecoveryBlocked}</p>
            <p>
              <button
                className="v4-btn-manual-rx"
                type="button"
                onClick={() => void reconcileOriginalApply()}
                disabled={busy}
              >
                {encounterDraftWriteCopy.reconcileAction}
              </button>
            </p>
            {onOpenManualPrescription ? (
              <p>
                <button
                  className="v4-btn-manual-rx"
                  type="button"
                  onClick={() => onOpenManualPrescription()}
                  disabled={busy}
                >
                  {encounterDraftWriteCopy.viewDraftAction}
                </button>
              </p>
            ) : null}
          </>
        ) : null}
        {error ? <p role="alert">{error}</p> : null}
        {applyMessage && !formalPrescriptionSigned ? (
          <p role="status">{applyMessage}</p>
        ) : null}
        {!result && !error && !writeGate ? (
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
                    {!formalPrescriptionSigned && candidate.kind === "TCM_FORMULA"
                      ? ` · ${medicationCandidateCopy.formulaDraft}`
                      : null}
                  </small>
                  <small>
                    {candidate.evidence[0]?.displayLabel ??
                      candidate.evidence[0]?.sourceType ??
                      "无出处"}
                  </small>
                </div>
                {formalPrescriptionSigned ? (
                  <span>已纳入正式处方</span>
                ) : (
                  <button
                    className={
                      mayApply
                        ? "v4-btn-add-mini"
                        : "v4-btn-add-mini v4-btn-add-mini--blocked"
                    }
                    type="button"
                    disabled={busy || !mayApply || writeLocked}
                    onClick={() => void apply(candidate.candidateId)}
                  >
                    {mayApply
                      ? medicationCandidateCopy.applyAction
                      : medicationCandidateCopy.blockedAction}
                  </button>
                )}
              </div>
            );
          })}
        </div>
        <p>{medicationCandidateCopy.manualEntryHint}</p>
        <button
          className="v4-btn-manual-rx"
          type="button"
          onClick={() => onOpenManualPrescription?.()}
          disabled={!onOpenManualPrescription || writeLocked}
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
